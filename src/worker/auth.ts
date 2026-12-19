import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { hashPassword, newRecoveryCode, newTotpSecret, normalizeRecovery, totpUri, verifyPassword, verifyTotp } from './crypto';
import { endSession, requireAuth, startSession } from './session';
import type { AppEnv } from './types';
import { HttpError, b64url, clientIp, fromB64url, now, randomToken, sha256, uid } from './util';

interface LoginRow {
  id: string;
  password_hash: string;
  totp_secret: string | null;
  totp_enabled: number;
  disabled: number;
}

const WINDOW = 15 * 60_000;
const MAX_FAILS = 8;

const rpFor = (c: { req: { url: string }; env: { SITE_ORIGIN: string } }) => {
  const url = new URL(c.req.url);
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  return local ? { id: url.hostname, origin: url.origin } : { id: new URL(c.env.SITE_ORIGIN).hostname, origin: c.env.SITE_ORIGIN };
};

const checkRate = async (db: D1Database, keys: string[]) => {
  for (const key of keys) {
    const row = await db.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE key = ? AND at > ?').bind(key, now() - WINDOW).first<{ n: number }>();
    if ((row?.n ?? 0) >= MAX_FAILS) throw new HttpError(429, 'Too many attempts. Try again in a few minutes.');
  }
};
const fail = async (db: D1Database, keys: string[]) => {
  await db.batch(keys.map((k) => db.prepare('INSERT INTO login_attempts (key, at) VALUES (?, ?)').bind(k, now())));
  await db.prepare('DELETE FROM login_attempts WHERE at < ?').bind(now() - WINDOW).run();
};

export const issueRecoveryCodes = async (db: D1Database, userId: string) => {
  const codes = Array.from({ length: 10 }, newRecoveryCode);
  const hashes = await Promise.all(codes.map((c) => sha256(normalizeRecovery(c))));
  await db.batch([
    db.prepare('DELETE FROM recovery_codes WHERE user_id = ?').bind(userId),
    ...hashes.map((h) => db.prepare('INSERT INTO recovery_codes (user_id, code_hash) VALUES (?, ?)').bind(userId, h)),
  ]);
  return codes;
};

const consumeRecovery = async (db: D1Database, userId: string, code: string) => {
  const hash = await sha256(normalizeRecovery(code));
  const row = await db.prepare('SELECT id FROM recovery_codes WHERE user_id = ? AND code_hash = ? AND used_at IS NULL').bind(userId, hash).first<{ id: number }>();
  if (!row) return false;
  await db.prepare('UPDATE recovery_codes SET used_at = ? WHERE id = ?').bind(now(), row.id).run();
  return true;
};

const pub = new Hono<AppEnv>();

pub.get('/config', (c) => c.json({ google: !!(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET) }));

pub.post('/login', async (c) => {
  const body = await c.req.json<{ identifier?: string; password?: string }>().catch(() => ({}) as { identifier?: string; password?: string });
  const identifier = (body.identifier ?? '').trim().toLowerCase();
  const password = body.password ?? '';
  if (!identifier || !password) throw new HttpError(400, 'Username and password are required');
  const keys = [`ip:${clientIp(c.req.raw)}`, `user:${identifier}`];
  await checkRate(c.env.DB, keys);
  const row = await c.env.DB.prepare('SELECT id, password_hash, totp_secret, totp_enabled, disabled FROM users WHERE username = ? OR email = ?')
    .bind(identifier, identifier)
    .first<LoginRow>();
  const ok = row ? await verifyPassword(password, row.password_hash) : (await verifyPassword(password, 'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'), false);
  if (!row || !ok || row.disabled) {
    await fail(c.env.DB, keys);
    throw new HttpError(401, 'Invalid credentials');
  }
  const passkeys = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ?').bind(row.id).first<{ n: number }>();
  if (row.totp_enabled || (passkeys?.n ?? 0) > 0) {
    const ticket = randomToken(24);
    await c.env.DB.prepare('INSERT INTO challenges (id, kind, user_id, data, expires_at) VALUES (?, ?, ?, ?, ?)')
      .bind(await sha256(ticket), 'mfa', row.id, '{}', now() + 5 * 60_000)
      .run();
    return c.json({ mfa: { ticket, totp: !!row.totp_enabled, passkey: (passkeys?.n ?? 0) > 0 } });
  }
  await startSession(c, row.id);
  return c.json({ ok: true });
});

pub.post('/login/mfa', async (c) => {
  const body = await c.req.json<{ ticket?: string; code?: string; recovery?: string }>().catch(() => ({}) as { ticket?: string; code?: string; recovery?: string });
  const id = await sha256(body.ticket ?? '');
  const ch = await c.env.DB.prepare("SELECT user_id, expires_at FROM challenges WHERE id = ? AND kind = 'mfa'").bind(id).first<{ user_id: string; expires_at: number }>();
  if (!ch || ch.expires_at < now()) throw new HttpError(401, 'Login expired, start again');
  const keys = [`mfa:${ch.user_id}`];
  await checkRate(c.env.DB, keys);
  const user = await c.env.DB.prepare('SELECT totp_secret FROM users WHERE id = ?').bind(ch.user_id).first<{ totp_secret: string | null }>();
  let ok = false;
  if (body.code && user?.totp_secret) ok = await verifyTotp(user.totp_secret, body.code);
  else if (body.recovery) ok = await consumeRecovery(c.env.DB, ch.user_id, body.recovery);
  if (!ok) {
    await fail(c.env.DB, keys);
    throw new HttpError(401, 'Invalid code');
  }
  await c.env.DB.prepare('DELETE FROM challenges WHERE id = ?').bind(id).run();
  await startSession(c, ch.user_id);
  return c.json({ ok: true });
});

pub.post('/login/passkey/options', async (c) => {
  const rp = rpFor(c);
  const options = await generateAuthenticationOptions({ rpID: rp.id, userVerification: 'preferred' });
  const cid = randomToken(18);
  await c.env.DB.prepare('INSERT INTO challenges (id, kind, user_id, data, expires_at) VALUES (?, ?, NULL, ?, ?)')
    .bind(cid, 'passkey-login', options.challenge, now() + 5 * 60_000)
    .run();
  return c.json({ options, challengeId: cid });
});

pub.post('/login/passkey/verify', async (c) => {
  const body = await c.req.json<{ challengeId: string; response: AuthenticationResponseJSON }>();
  const ch = await c.env.DB.prepare("SELECT data, expires_at FROM challenges WHERE id = ? AND kind = 'passkey-login'").bind(body.challengeId).first<{ data: string; expires_at: number }>();
  await c.env.DB.prepare('DELETE FROM challenges WHERE id = ?').bind(body.challengeId).run();
  if (!ch || ch.expires_at < now()) throw new HttpError(401, 'Passkey login expired');
  const key = await c.env.DB.prepare('SELECT p.id, p.user_id, p.public_key, p.counter, p.transports, u.disabled FROM passkeys p JOIN users u ON u.id = p.user_id WHERE p.id = ?')
    .bind(body.response.id)
    .first<{ id: string; user_id: string; public_key: string; counter: number; transports: string | null; disabled: number }>();
  if (!key || key.disabled) throw new HttpError(401, 'Unknown passkey');
  const rp = rpFor(c);
  try {
    const result = await verifyAuthenticationResponse({
      response: body.response,
      expectedChallenge: ch.data,
      expectedOrigin: rp.origin,
      expectedRPID: rp.id,
      credential: { id: key.id, publicKey: fromB64url(key.public_key), counter: key.counter, transports: key.transports ? JSON.parse(key.transports) : undefined },
    });
    if (!result.verified) throw new Error('not verified');
    await c.env.DB.prepare('UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?').bind(result.authenticationInfo.newCounter, now(), key.id).run();
  } catch {
    throw new HttpError(401, 'Passkey verification failed');
  }
  await startSession(c, key.user_id);
  return c.json({ ok: true });
});

pub.get('/google/start', async (c) => {
  if (!c.env.GOOGLE_CLIENT_ID) throw new HttpError(404, 'Google sign-in is not configured');
  const state = randomToken(18);
  const verifier = randomToken(32);
  await c.env.DB.prepare('INSERT INTO challenges (id, kind, user_id, data, expires_at) VALUES (?, ?, NULL, ?, ?)').bind(state, 'google', verifier, now() + 10 * 60_000).run();
  setCookie(c, 'bd_oauth', state, { httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Lax', path: '/api/auth/google', maxAge: 600 });
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const redirect = `${rpFor(c).origin}/api/auth/google/callback`;
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: c.env.GOOGLE_CLIENT_ID,
    redirect_uri: redirect,
    response_type: 'code',
    scope: 'openid email',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return c.redirect(url.toString());
});

pub.get('/google/callback', async (c) => {
  const fail = (msg: string) => c.redirect(`/login?error=${encodeURIComponent(msg)}`);
  const state = c.req.query('state') ?? '';
  const code = c.req.query('code');
  if (!code || !state || getCookie(c, 'bd_oauth') !== state) return fail('Google sign-in failed');
  const ch = await c.env.DB.prepare("SELECT data, expires_at FROM challenges WHERE id = ? AND kind = 'google'").bind(state).first<{ data: string; expires_at: number }>();
  await c.env.DB.prepare('DELETE FROM challenges WHERE id = ?').bind(state).run();
  if (!ch || ch.expires_at < now()) return fail('Google sign-in expired');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: c.env.GOOGLE_CLIENT_ID ?? '',
      client_secret: c.env.GOOGLE_CLIENT_SECRET ?? '',
      redirect_uri: `${rpFor(c).origin}/api/auth/google/callback`,
      grant_type: 'authorization_code',
      code_verifier: ch.data,
    }),
  });
  if (!res.ok) return fail('Google sign-in failed');
  const { id_token } = (await res.json()) as { id_token?: string };
  const claims = id_token ? (JSON.parse(new TextDecoder().decode(fromB64url(id_token.split('.')[1]))) as { sub: string; email?: string; email_verified?: boolean; aud: string }) : null;
  if (!claims || claims.aud !== c.env.GOOGLE_CLIENT_ID || !claims.email_verified || !claims.email) return fail('Google account not verified');
  const user = await c.env.DB.prepare('SELECT id, google_sub, disabled FROM users WHERE email = ?').bind(claims.email.toLowerCase()).first<{ id: string; google_sub: string | null; disabled: number }>();
  if (!user || user.disabled) return fail('No account is linked to this Google address');
  if (user.google_sub && user.google_sub !== claims.sub) return fail('This account is linked to another Google identity');
  if (!user.google_sub) await c.env.DB.prepare('UPDATE users SET google_sub = ? WHERE id = ?').bind(claims.sub, user.id).run();
  await startSession(c, user.id);
  return c.redirect('/');
});

pub.post('/logout', async (c) => {
  await endSession(c);
  return c.json({ ok: true });
});

export const authPublic = pub;

const me = new Hono<AppEnv>();
me.use('*', requireAuth);

me.get('/', async (c) => {
  const user = c.get('user');
  const passkeys = await c.env.DB.prepare('SELECT id, name, created_at, last_used_at FROM passkeys WHERE user_id = ? ORDER BY created_at').bind(user.id).all();
  const rec = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ? AND used_at IS NULL').bind(user.id).first<{ n: number }>();
  const extra = await c.env.DB.prepare('SELECT google_sub IS NOT NULL AS google FROM users WHERE id = ?').bind(user.id).first<{ google: number }>();
  return c.json({ user, passkeys: passkeys.results, recoveryLeft: rec?.n ?? 0, google: !!extra?.google });
});

me.patch('/', async (c) => {
  const user = c.get('user');
  const b = await c.req.json<{ display_name?: string; theme?: string; avatar?: string | null; email?: string }>();
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (typeof b.display_name === 'string') (sets.push('display_name = ?'), vals.push(b.display_name.trim().slice(0, 80)));
  if (b.theme && ['system', 'light', 'dark'].includes(b.theme)) (sets.push('theme = ?'), vals.push(b.theme));
  if (b.avatar === null) sets.push('avatar = NULL');
  else if (typeof b.avatar === 'string') {
    if (!/^data:image\/(jpeg|png|webp);base64,/.test(b.avatar) || b.avatar.length > 300_000) throw new HttpError(400, 'Invalid avatar');
    sets.push('avatar = ?');
    vals.push(b.avatar);
  }
  if (typeof b.email === 'string') {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email)) throw new HttpError(400, 'Invalid email');
    sets.push('email = ?');
    vals.push(b.email.trim().toLowerCase());
  }
  if (sets.length) await c.env.DB.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, user.id).run();
  return c.json({ ok: true });
});

me.post('/password', async (c) => {
  const user = c.get('user');
  const b = await c.req.json<{ current: string; next: string }>();
  if (!b.next || b.next.length < 10) throw new HttpError(400, 'The new password needs at least 10 characters');
  const row = await c.env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(user.id).first<{ password_hash: string }>();
  if (!row || !(await verifyPassword(b.current ?? '', row.password_hash))) throw new HttpError(403, 'Current password is wrong');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').bind(await hashPassword(b.next), user.id),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND id <> ?').bind(user.id, c.get('sessionId') ?? ''),
  ]);
  return c.json({ ok: true });
});

me.post('/totp/setup', async (c) => {
  const user = c.get('user');
  if (user.totp_enabled) throw new HttpError(409, 'Two-factor authentication is already on');
  const secret = newTotpSecret();
  await c.env.DB.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').bind(secret, user.id).run();
  return c.json({ secret, uri: totpUri(secret, user.email) });
});

me.post('/totp/enable', async (c) => {
  const user = c.get('user');
  const { code } = await c.req.json<{ code: string }>();
  const row = await c.env.DB.prepare('SELECT totp_secret FROM users WHERE id = ?').bind(user.id).first<{ totp_secret: string | null }>();
  if (!row?.totp_secret || !(await verifyTotp(row.totp_secret, code ?? ''))) throw new HttpError(400, 'That code is not valid');
  await c.env.DB.prepare('UPDATE users SET totp_enabled = 1 WHERE id = ?').bind(user.id).run();
  return c.json({ recoveryCodes: await issueRecoveryCodes(c.env.DB, user.id) });
});

me.post('/totp/disable', async (c) => {
  const user = c.get('user');
  const { password } = await c.req.json<{ password: string }>();
  const row = await c.env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(user.id).first<{ password_hash: string }>();
  if (!row || !(await verifyPassword(password ?? '', row.password_hash))) throw new HttpError(403, 'Password is wrong');
  await c.env.DB.prepare('UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?').bind(user.id).run();
  const pk = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ?').bind(user.id).first<{ n: number }>();
  if (!pk?.n) await c.env.DB.prepare('DELETE FROM recovery_codes WHERE user_id = ?').bind(user.id).run();
  return c.json({ ok: true });
});

me.post('/recovery', async (c) => {
  const user = c.get('user');
  const { password } = await c.req.json<{ password: string }>();
  const row = await c.env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(user.id).first<{ password_hash: string }>();
  if (!row || !(await verifyPassword(password ?? '', row.password_hash))) throw new HttpError(403, 'Password is wrong');
  const pk = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ?').bind(user.id).first<{ n: number }>();
  if (!user.totp_enabled && !pk?.n) throw new HttpError(400, 'Turn on two-factor authentication or add a passkey first');
  return c.json({ recoveryCodes: await issueRecoveryCodes(c.env.DB, user.id) });
});

me.post('/passkeys/options', async (c) => {
  const user = c.get('user');
  const rp = rpFor(c);
  const existing = await c.env.DB.prepare('SELECT id, transports FROM passkeys WHERE user_id = ?').bind(user.id).all<{ id: string; transports: string | null }>();
  const options = await generateRegistrationOptions({
    rpName: 'Birb Docs',
    rpID: rp.id,
    userName: user.email,
    userDisplayName: user.display_name || user.username,
    userID: new TextEncoder().encode(user.id),
    attestationType: 'none',
    excludeCredentials: existing.results.map((k) => ({ id: k.id, transports: k.transports ? JSON.parse(k.transports) : undefined })),
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
  });
  const cid = randomToken(18);
  await c.env.DB.prepare('INSERT INTO challenges (id, kind, user_id, data, expires_at) VALUES (?, ?, ?, ?, ?)').bind(cid, 'passkey-register', user.id, options.challenge, now() + 5 * 60_000).run();
  return c.json({ options, challengeId: cid });
});

me.post('/passkeys/verify', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ challengeId: string; name?: string; response: RegistrationResponseJSON }>();
  const ch = await c.env.DB.prepare("SELECT data, expires_at FROM challenges WHERE id = ? AND kind = 'passkey-register' AND user_id = ?").bind(body.challengeId, user.id).first<{ data: string; expires_at: number }>();
  await c.env.DB.prepare('DELETE FROM challenges WHERE id = ?').bind(body.challengeId).run();
  if (!ch || ch.expires_at < now()) throw new HttpError(400, 'Registration expired');
  const rp = rpFor(c);
  const result = await verifyRegistrationResponse({ response: body.response, expectedChallenge: ch.data, expectedOrigin: rp.origin, expectedRPID: rp.id }).catch(() => null);
  if (!result?.verified) throw new HttpError(400, 'Passkey could not be verified');
  const cred = result.registrationInfo.credential;
  await c.env.DB.prepare('INSERT INTO passkeys (id, user_id, name, public_key, counter, transports, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(cred.id, user.id, (body.name ?? 'Passkey').trim().slice(0, 60) || 'Passkey', b64url(cred.publicKey), cred.counter, JSON.stringify(cred.transports ?? []), now())
    .run();
  const left = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ? AND used_at IS NULL').bind(user.id).first<{ n: number }>();
  return c.json({ ok: true, recoveryCodes: left?.n ? undefined : await issueRecoveryCodes(c.env.DB, user.id) });
});

me.delete('/passkeys/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM passkeys WHERE id = ? AND user_id = ?').bind(c.req.param('id'), c.get('user').id).run();
  return c.json({ ok: true });
});

me.get('/tokens', async (c) => {
  const rows = await c.env.DB.prepare('SELECT id, name, prefix, created_at, last_used_at, expires_at FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC').bind(c.get('user').id).all();
  return c.json(rows.results);
});

me.post('/tokens', async (c) => {
  const user = c.get('user');
  if (user.via === 'token') throw new HttpError(403, 'Tokens cannot create tokens');
  const b = await c.req.json<{ name: string; days?: number }>();
  const secret = `bd_${randomToken(30)}`;
  const id = uid();
  await c.env.DB.prepare('INSERT INTO api_tokens (id, user_id, name, token_hash, prefix, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, user.id, (b.name ?? 'token').trim().slice(0, 60) || 'token', await sha256(secret), secret.slice(0, 8), now(), b.days ? now() + b.days * 86_400_000 : null)
    .run();
  return c.json({ id, token: secret });
});

me.delete('/tokens/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM api_tokens WHERE id = ? AND user_id = ?').bind(c.req.param('id'), c.get('user').id).run();
  return c.json({ ok: true });
});

me.get('/sessions', async (c) => {
  const rows = await c.env.DB.prepare('SELECT id, created_at, expires_at, ip, user_agent FROM sessions WHERE user_id = ? ORDER BY created_at DESC').bind(c.get('user').id).all();
  return c.json({ current: c.get('sessionId'), sessions: rows.results });
});

me.delete('/sessions/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?').bind(c.req.param('id'), c.get('user').id).run();
  return c.json({ ok: true });
});

export const authMe = me;

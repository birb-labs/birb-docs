import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv, User } from './types';
import { HttpError, clientIp, now, randomToken, sha256 } from './util';

export const COOKIE = 'bd_session';
const DAY = 86_400_000;
const SESSION_TTL = 14 * DAY;

const USER_COLUMNS = 'id, username, email, display_name, role, must_change_password, avatar, totp_enabled, disabled, theme';

export const startSession = async (c: Context<AppEnv>, userId: string) => {
  const token = randomToken();
  const id = await sha256(token);
  await c.env.DB.prepare('INSERT INTO sessions (id, user_id, created_at, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, userId, now(), now() + SESSION_TTL, clientIp(c.req.raw), (c.req.header('user-agent') ?? '').slice(0, 200))
    .run();
  await c.env.DB.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(now(), userId).run();
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL / 1000,
  });
};

export const endSession = async (c: Context<AppEnv>) => {
  const token = getCookie(c, COOKIE);
  if (token) await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(await sha256(token)).run();
  deleteCookie(c, COOKIE, { path: '/' });
};

export const resolveUser = async (c: Context<AppEnv>): Promise<User | null> => {
  const bearer = c.req.header('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (bearer) {
    const row = await c.env.DB.prepare(
      `SELECT t.id AS token_id, t.expires_at, ${USER_COLUMNS.split(', ').map((x) => `u.${x}`).join(', ')}
       FROM api_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ?`,
    )
      .bind(await sha256(bearer))
      .first<User & { token_id: string; expires_at: number | null }>();
    if (!row || row.disabled || (row.expires_at && row.expires_at < now())) return null;
    c.executionCtx.waitUntil(c.env.DB.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?').bind(now(), row.token_id).run());
    return { ...row, via: 'token' };
  }

  const token = getCookie(c, COOKIE);
  if (!token) return null;
  const sid = await sha256(token);
  const row = await c.env.DB.prepare(
    `SELECT s.expires_at, ${USER_COLUMNS.split(', ').map((x) => `u.${x}`).join(', ')}
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`,
  )
    .bind(sid)
    .first<User & { expires_at: number }>();
  if (!row || row.expires_at < now() || row.disabled) return null;
  if (row.expires_at - now() < SESSION_TTL / 2) {
    c.executionCtx.waitUntil(c.env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').bind(now() + SESSION_TTL, sid).run());
  }
  c.set('sessionId', sid);
  return { ...row, via: 'session' };
};

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = await resolveUser(c);
  if (!user) throw new HttpError(401, 'Authentication required');
  if (user.via === 'session' && !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && c.req.header('x-requested-with') !== 'birb-docs') {
    throw new HttpError(403, 'Missing CSRF header');
  }
  c.set('user', user);
  await next();
};

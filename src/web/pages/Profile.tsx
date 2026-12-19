import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { startRegistration } from '@simplewebauthn/browser';
import { ago, del, get, patch, post } from '../lib/api';
import { useApp } from '../lib/app';
import { Alert, Avatar, confirmBox, Field, useAsync } from '../components/ui';

const resize = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const size = 192;
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const s = Math.min(img.width, img.height);
      c.getContext('2d')!.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => reject(new Error('That image could not be read'));
    img.src = URL.createObjectURL(file);
  });

const Codes = ({ codes, onDone }: { codes: string[]; onDone: () => void }) => (
  <div className="card" style={{ marginBottom: 16 }}>
    <b>Recovery codes</b>
    <p className="muted">Save these now. Each code works once and they will not be shown again.</p>
    <div className="codes">
      {codes.map((c) => (
        <span key={c}>{c}</span>
      ))}
    </div>
    <div className="row" style={{ marginTop: 10 }}>
      <button className="btn btn-sm" onClick={() => navigator.clipboard.writeText(codes.join('\n'))}>Copy</button>
      <button className="btn btn-sm" onClick={onDone}>I saved them</button>
    </div>
  </div>
);

export const Profile = () => {
  const { me, refreshMe } = useApp();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [name, setName] = useState(me?.user.display_name ?? '');
  const [email, setEmail] = useState(me?.user.email ?? '');
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [totp, setTotp] = useState<{ secret: string; uri: string; qr: string } | null>(null);
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const [tokens, setTokens] = useState<any[]>([]);
  const [newToken, setNewToken] = useState('');
  const [tokenName, setTokenName] = useState('');
  const [sessions, setSessions] = useState<{ current: string; sessions: any[] }>({ current: '', sessions: [] });
  const file = useRef<HTMLInputElement>(null);
  const { busy, error, run } = useAsync();

  const loadLists = () => {
    get('/me/tokens').then(setTokens).catch(() => {});
    get('/me/sessions').then(setSessions).catch(() => {});
  };
  useEffect(loadLists, []);
  if (!me) return null;
  const u = me.user;
  const forced = u.must_change_password === 1;

  const startTotp = () =>
    run(async () => {
      const r = await post('/me/totp/setup');
      setTotp({ ...r, qr: await QRCode.toDataURL(r.uri, { margin: 1, width: 200 }) });
    });

  return (
    <div className="page" style={{ maxWidth: 820 }}>
      <h1>Profile and security</h1>
      {forced && <Alert kind="warn">Choose a new password before you continue.</Alert>}
      {params.get('force') && !forced && <Alert kind="info">Password updated.</Alert>}
      <Alert>{error}</Alert>
      {msg && <Alert kind="info">{msg}</Alert>}
      {codes && <Codes codes={codes} onDone={() => (setCodes(null), refreshMe())} />}

      <section className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginTop: 0 }}>Account</h3>
        <div className="row" style={{ marginBottom: 14 }}>
          <Avatar user={u} size={56} />
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => e.target.files?.[0] && run(async () => (await patch('/me', { avatar: await resize(e.target.files![0]) }), await refreshMe()))} />
          <button className="btn btn-sm" onClick={() => file.current?.click()}>Change picture</button>
          {u.avatar && <button className="btn btn-sm" onClick={() => run(async () => (await patch('/me', { avatar: null }), await refreshMe()))}>Remove</button>}
        </div>
        <Field label="Display name">
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Email">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <div className="muted" style={{ marginBottom: 12 }}>Username: {u.username}, role: {u.role}</div>
        <button className="btn btn-primary" disabled={busy} onClick={() => run(async () => (await patch('/me', { display_name: name, email }), await refreshMe(), setMsg('Saved')))}>
          Save
        </button>
      </section>

      <section className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginTop: 0 }}>Password</h3>
        <Field label="Current password">
          <input type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" />
        </Field>
        <Field label="New password (10+ characters)">
          <input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
        </Field>
        <button
          className="btn btn-primary"
          disabled={busy || next.length < 10}
          onClick={() =>
            run(async () => {
              await post('/me/password', { current: cur, next });
              setCur('');
              setNext('');
              await refreshMe();
              setMsg('Password changed');
              if (forced) nav('/profile?force=1');
            })
          }
        >
          Change password
        </button>
      </section>

      <section className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginTop: 0 }}>Two-step verification</h3>
        {u.totp_enabled ? (
          <>
            <p>Authenticator app is on. Recovery codes left: {me.recoveryLeft}.</p>
            <Field label="Password (to confirm)">
              <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} />
            </Field>
            <div className="row">
              <button className="btn" disabled={busy || !pw} onClick={() => run(async () => (setCodes((await post('/me/recovery', { password: pw })).recoveryCodes), setPw('')))}>
                Generate new recovery codes
              </button>
              <button className="btn btn-danger" disabled={busy || !pw} onClick={() => run(async () => (await post('/me/totp/disable', { password: pw }), setPw(''), await refreshMe()))}>
                Turn off
              </button>
            </div>
          </>
        ) : totp ? (
          <>
            <p>Scan the code with an authenticator app, then enter the 6 digit code it shows.</p>
            <div className="qr">
              <img src={totp.qr} alt="QR code" width={200} height={200} />
            </div>
            <p className="muted">Or enter this key manually: <code>{totp.secret}</code></p>
            <div className="row">
              <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" inputMode="numeric" style={{ maxWidth: 160 }} />
              <button className="btn btn-primary" disabled={busy || code.length < 6} onClick={() => run(async () => (setCodes((await post('/me/totp/enable', { code })).recoveryCodes), setTotp(null), setCode(''), await refreshMe()))}>
                Turn on
              </button>
            </div>
          </>
        ) : (
          <button className="btn btn-primary" onClick={startTotp}>
            Set up an authenticator app
          </button>
        )}
      </section>

      <section className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginTop: 0 }}>Passkeys</h3>
        {me.passkeys.map((p) => (
          <div className="row" key={p.id} style={{ marginBottom: 6 }}>
            <span className="grow">{p.name} <span className="muted">added {ago(p.created_at)}</span></span>
            <button className="btn btn-sm btn-danger" onClick={() => confirmBox('Remove this passkey?') && run(async () => (await del(`/me/passkeys/${encodeURIComponent(p.id)}`), await refreshMe()))}>
              Remove
            </button>
          </div>
        ))}
        <button
          className="btn"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const { options, challengeId } = await post('/me/passkeys/options');
              const response = await startRegistration({ optionsJSON: options });
              const r = await post('/me/passkeys/verify', { challengeId, response, name: window.prompt('Name this passkey', 'My device') || 'Passkey' });
              if (r.recoveryCodes) setCodes(r.recoveryCodes);
              await refreshMe();
            })
          }
        >
          Add a passkey
        </button>
      </section>

      <section className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginTop: 0 }}>Access tokens and MCP</h3>
        <p className="muted">Tokens let tools read and write your projects through the API and the MCP server. They act with your permissions.</p>
        {newToken && (
          <>
            <Alert kind="info">Copy the token now, it will not be shown again.</Alert>
            <Field label="Token">
              <input readOnly value={newToken} onFocus={(e) => e.target.select()} />
            </Field>
            <Field label="MCP configuration (Claude Code)">
              <textarea readOnly rows={3} value={`claude mcp add --transport http birb-docs ${location.origin}/mcp --header "Authorization: Bearer ${newToken}"`} onFocus={(e) => e.target.select()} />
            </Field>
          </>
        )}
        {tokens.map((t) => (
          <div className="row" key={t.id} style={{ marginBottom: 6 }}>
            <span className="grow">
              {t.name} <code>{t.prefix}...</code> <span className="muted">{t.last_used_at ? `used ${ago(t.last_used_at)}` : 'never used'}</span>
            </span>
            <button className="btn btn-sm btn-danger" onClick={() => run(async () => (await del(`/me/tokens/${t.id}`), loadLists()))}>
              Revoke
            </button>
          </div>
        ))}
        <div className="row">
          <input placeholder="Token name" value={tokenName} onChange={(e) => setTokenName(e.target.value)} style={{ maxWidth: 220 }} />
          <button className="btn" disabled={busy || !tokenName.trim()} onClick={() => run(async () => (setNewToken((await post('/me/tokens', { name: tokenName })).token), setTokenName(''), loadLists()))}>
            Create token
          </button>
        </div>
      </section>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>Sessions</h3>
        {sessions.sessions.map((s) => (
          <div className="row" key={s.id} style={{ marginBottom: 6 }}>
            <span className="grow">
              {s.id === sessions.current ? <b>This device</b> : 'Signed in'} <span className="muted">{ago(s.created_at)}, {String(s.user_agent ?? '').slice(0, 60)}</span>
            </span>
            {s.id !== sessions.current && (
              <button className="btn btn-sm" onClick={() => run(async () => (await del(`/me/sessions/${s.id}`), loadLists()))}>
                Sign out
              </button>
            )}
          </div>
        ))}
      </section>
    </div>
  );
};

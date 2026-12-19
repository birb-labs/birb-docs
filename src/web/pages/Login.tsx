import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { startAuthentication } from '@simplewebauthn/browser';
import { get, post } from '../lib/api';
import { useApp } from '../lib/app';
import { Alert, Field, useAsync } from '../components/ui';
import { Logo } from '../components/Shell';

export const Login = () => {
  const { me, loading, refreshMe } = useApp();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [google, setGoogle] = useState(false);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [mfa, setMfa] = useState<{ ticket: string; totp: boolean; passkey: boolean } | null>(null);
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const { busy, error, setError, run } = useAsync();

  useEffect(() => {
    get('/auth/config').then((c) => setGoogle(!!c.google)).catch(() => {});
    if (params.get('error')) setError(params.get('error')!);
  }, []);

  if (!loading && me) return <Navigate to="/" replace />;

  const done = async () => {
    await refreshMe();
    nav('/', { replace: true });
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      const r = await post('/auth/login', { identifier, password });
      if (r.mfa) setMfa(r.mfa);
      else await done();
    });
  };

  const submitMfa = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      await post('/auth/login/mfa', { ticket: mfa!.ticket, ...(useRecovery ? { recovery: code } : { code }) });
      await done();
    });
  };

  const passkey = () =>
    run(async () => {
      const { options, challengeId } = await post('/auth/login/passkey/options');
      const response = await startAuthentication({ optionsJSON: options });
      await post('/auth/login/passkey/verify', { challengeId, response });
      await done();
    });

  return (
    <div className="auth">
      <div className="card auth-card">
        <div className="brand" style={{ marginBottom: 18 }}>
          <Logo /> Birb Docs
        </div>
        <Alert>{error}</Alert>
        {!mfa ? (
          <>
            <h1>Sign in</h1>
            <p className="muted" style={{ marginTop: 0 }}>Use your username or email.</p>
            <form onSubmit={submit}>
              <Field label="Username or email">
                <input autoFocus autoComplete="username webauthn" value={identifier} onChange={(e) => setIdentifier(e.target.value)} />
              </Field>
              <Field label="Password">
                <input type="password" autoComplete="current-password webauthn" value={password} onChange={(e) => setPassword(e.target.value)} />
              </Field>
              <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center' }} disabled={busy}>
                Sign in
              </button>
            </form>
            <div className="divider">or</div>
            <div style={{ display: 'grid', gap: 8 }}>
              <button className="btn" style={{ justifyContent: 'center' }} onClick={passkey} disabled={busy}>
                Sign in with a passkey
              </button>
              {google && (
                <a className="btn" style={{ justifyContent: 'center' }} href="/api/auth/google/start">
                  Sign in with Google
                </a>
              )}
            </div>
          </>
        ) : (
          <>
            <h1>Two-step verification</h1>
            <form onSubmit={submitMfa}>
              {mfa.totp && (
                <Field label={useRecovery ? 'Recovery code' : 'Authenticator code'}>
                  <input autoFocus inputMode={useRecovery ? 'text' : 'numeric'} autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
                </Field>
              )}
              {mfa.totp && (
                <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center' }} disabled={busy}>
                  Verify
                </button>
              )}
            </form>
            <div className="row" style={{ marginTop: 12 }}>
              {mfa.totp && (
                <button className="btn btn-sm btn-ghost" onClick={() => (setUseRecovery(!useRecovery), setCode(''))}>
                  {useRecovery ? 'Use authenticator code' : 'Use a recovery code'}
                </button>
              )}
              {mfa.passkey && !mfa.totp && <p className="muted">Use a passkey or a recovery code.</p>}
            </div>
            {mfa.passkey && !mfa.totp && (
              <>
                <button className="btn" style={{ width: '100%', justifyContent: 'center', marginBottom: 8 }} onClick={passkey}>
                  Use a passkey
                </button>
                <form onSubmit={(e) => (e.preventDefault(), setUseRecovery(true), submitMfa(e))}>
                  <Field label="Recovery code">
                    <input value={code} onChange={(e) => (setUseRecovery(true), setCode(e.target.value))} />
                  </Field>
                  <button className="btn" disabled={busy}>Verify</button>
                </form>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
};

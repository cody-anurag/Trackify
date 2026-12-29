import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import Icon from '../components/Icon';
import { GhostButton, GlowButton, Spinner } from '../components/ui';
import { useAuth } from '../context/AuthContext';

function Shell({ icon = 'check', title, children }) {
  return (
    <div className="bk-auth">
      <div className="bk-card bk-auth__card bk-verify">
        <div className="bk-verify__icon"><Icon name={icon} size={22} stroke={2.5} /></div>
        <h1 className="bk-auth__title">{title}</h1>
        {children}
      </div>
    </div>
  );
}

/** /verify-email?token=...  Opened from the link in the email. */
export default function VerifyEmail() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { status, user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [state, setState] = useState(token ? 'working' : 'error');
  const [message, setMessage] = useState(token ? '' : 'This link is invalid.');
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return; // React runs effects twice in development, a link can only be used once
    started.current = true;
    api.post('/auth/verify-email', { token }).then(
      async () => {
        await refreshUser();
        setState('done');
      },
      async (err) => {
        // Already confirmed in another tab? Then the account is fine.
        await refreshUser();
        setMessage(err.message);
        setState('error');
      },
    );
  }, [token, refreshUser]);

  const alreadyDone = state === 'error' && status === 'authed' && user?.emailVerified;

  if (state === 'working') {
    return (
      <Shell icon="clock" title="Confirming your email">
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 20 }}><Spinner large /></div>
      </Shell>
    );
  }
  if (state === 'done' || alreadyDone) {
    return (
      <Shell title="Email confirmed">
        <p className="bk-auth__sub">Thanks, your email address is confirmed.</p>
        <div style={{ marginTop: 24 }}>
          <GlowButton size="lg" block onClick={() => navigate(status === 'authed' ? '/dashboard' : '/login', { replace: true })}>
            {status === 'authed' ? 'Go to dashboard' : 'Log in'}
          </GlowButton>
        </div>
      </Shell>
    );
  }
  return (
    <Shell icon="x" title="Link not valid">
      <p className="bk-auth__sub">{message || 'This link is invalid or has expired.'}</p>
      <div style={{ marginTop: 24 }}>
        <GlowButton size="lg" block onClick={() => navigate(status === 'authed' ? '/dashboard' : '/login', { replace: true })}>
          {status === 'authed' ? 'Send me a new link' : 'Log in to get a new link'}
        </GlowButton>
      </div>
      <p className="bk-auth__switch"><Link to="/" className="bk-linkbtn">Back to home</Link></p>
    </Shell>
  );
}

/** Shown in place of the app while the signed-in user has not confirmed their email. */
export function VerifyGate() {
  const { user, logout, refreshUser } = useAuth();
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [info, setInfo] = useState('');
  const [error, setError] = useState('');
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const resend = useCallback(async () => {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const res = await api.post('/auth/resend-verification');
      if (res.alreadyVerified) await refreshUser();
      else {
        setInfo('We sent you a new link. Check your inbox and your spam folder.');
        setWait(res.cooldownSec ?? 60);
      }
    } catch (err) {
      setError(err.message);
      if (err.code === 'too_soon') setWait(Number(/\d+/.exec(err.message)?.[0]) || 60);
    } finally {
      setBusy(false);
    }
  }, [refreshUser]);

  const check = async () => {
    setChecking(true);
    setError('');
    await refreshUser();
    setChecking(false);
  };

  return (
    <Shell icon="inbox" title="Confirm your email">
      <p className="bk-auth__sub">
        We sent a confirmation link to <strong style={{ color: '#fff', fontWeight: 500 }}>{user?.email}</strong>. Open it to start using Trackify.
      </p>
      {info && <div className="bk-banner bk-banner--info" role="status">{info}</div>}
      {error && <div className="bk-banner" role="alert">{error}</div>}
      <div className="bk-verify__actions">
        <GlowButton size="lg" block onClick={check} loading={checking}>I have confirmed it</GlowButton>
        <GhostButton size="lg" onClick={resend} disabled={busy || wait > 0} style={{ width: '100%', justifyContent: 'center' }}>
          {wait > 0 ? `Send again in ${wait}s` : 'Send the email again'}
        </GhostButton>
      </div>
      <p className="bk-auth__switch">
        Wrong address? <button type="button" className="bk-linkbtn" onClick={logout}>Log out</button>
      </p>
    </Shell>
  );
}

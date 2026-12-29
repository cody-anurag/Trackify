import { useState } from 'react';
import Icon from '../components/Icon';
import { GlowButton, Tabs } from '../components/ui';
import { useAuth } from '../context/AuthContext';

/** Google's four-colour "G" (brand colours are intentional). */
function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.1 5.5c4.3-4 6.7-9.9 6.7-16.9z" />
      <path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-2.9-.8-4.7s.3-3.3.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.1-5.5c-2 1.4-4.6 2.3-8.8 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}

/**
 * Login and sign-up in one card. `mode` is "login" or "signup".
 * Used on its own page (/login, /signup) and inside the landing page popup.
 * `onModeChange(mode)` switches tabs; `onDone()` runs after a successful login or sign-up.
 */
export default function AuthCard({ mode, onModeChange, onDone, notice = '' }) {
  const { login, signup, authConfig } = useAuth();
  const isSignup = mode === 'signup';
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setError('');
    if (isSignup && !form.name.trim()) return setError('Enter your name.');
    if (!form.email.trim()) return setError('Enter your email.');
    if (!form.password) return setError('Enter your password.');
    if (isSignup && form.password.length < 8) return setError('Password must be at least 8 characters.');
    setBusy(true);
    try {
      if (isSignup) await signup({ name: form.name.trim(), email: form.email.trim(), password: form.password });
      else await login({ email: form.email.trim(), password: form.password });
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="bk-card bk-auth__card">
      <div className="bk-auth__brand">
        <div className="bk-logo bk-logo--lg">
          <span className="bk-logo__mark">
            <Icon name="check" size={20} stroke={3} />
          </span>
          <span className="bk-logo__word">trackify</span>
        </div>
      </div>
      <div className="bk-auth__head">
        <h1 className="bk-auth__title">{isSignup ? 'Create your account' : 'Welcome back'}</h1>
        <p className="bk-auth__sub">{isSignup ? 'Turn YouTube playlists into a study plan you can finish.' : 'Log in to pick up where you left off.'}</p>
      </div>

      {notice && (
        <div className="bk-banner" role="alert" style={{ marginTop: 16 }}>
          {notice}
        </div>
      )}

      <Tabs
        value={mode}
        onChange={onModeChange}
        tabs={[
          { id: 'login', label: 'Log in' },
          { id: 'signup', label: 'Sign up' },
        ]}
      />

      {authConfig.googleEnabled && (
        <>
          <a className="bk-btn bk-btn--ghost bk-btn--lg bk-btn--block bk-google" href="/api/auth/google">
            <GoogleLogo />
            Continue with Google
          </a>
          <div className="bk-or" aria-hidden="true"><span>or</span></div>
        </>
      )}

      <form className="bk-auth__form" onSubmit={submit} noValidate>
        {isSignup && (
          <div className="bk-field">
            <label className="bk-label" htmlFor="auth-name">Name</label>
            <input id="auth-name" className="bk-input" value={form.name} onChange={set('name')} autoComplete="name" maxLength={60} placeholder="Your name" disabled={busy} data-autofocus />
          </div>
        )}
        <div className="bk-field">
          <label className="bk-label" htmlFor="auth-email">Email</label>
          <input id="auth-email" className="bk-input" type="email" value={form.email} onChange={set('email')} autoComplete="email" placeholder="you@example.com" disabled={busy} />
        </div>
        <div className="bk-field">
          <label className="bk-label" htmlFor="auth-password">Password</label>
          <div className="bk-input-wrap">
            <input
              id="auth-password"
              className="bk-input"
              type={showPassword ? 'text' : 'password'}
              value={form.password}
              onChange={set('password')}
              autoComplete={isSignup ? 'new-password' : 'current-password'}
              placeholder={isSignup ? 'At least 8 characters' : 'Your password'}
              disabled={busy}
            />
            <button type="button" onClick={() => setShowPassword((s) => !s)} aria-pressed={showPassword}>
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>

        {error && (
          <div className="bk-banner" role="alert">
            {error}
          </div>
        )}

        <GlowButton type="submit" size="lg" block loading={busy}>
          {isSignup ? 'Create account' : 'Log in'}
        </GlowButton>
      </form>

      <p className="bk-auth__switch">
        {isSignup ? (
          <>Already have an account? <button type="button" className="bk-linkbtn" onClick={() => onModeChange('login')}>Log in</button></>
        ) : (
          <>New to Trackify? <button type="button" className="bk-linkbtn" onClick={() => onModeChange('signup')}>Create an account</button></>
        )}
      </p>
    </div>
  );
}

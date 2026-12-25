import { useState } from 'react';
import Icon from '../components/Icon';
import { GlowButton, Tabs } from '../components/ui';
import { useAuth } from '../context/AuthContext';

/**
 * Login and sign-up in one card. `mode` is "login" or "signup".
 * Used on its own page (/login, /signup) and inside the landing page popup.
 * `onModeChange(mode)` switches tabs; `onDone()` runs after a successful login or sign-up.
 */
export default function AuthCard({ mode, onModeChange, onDone }) {
  const { login, signup } = useAuth();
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

      <Tabs
        value={mode}
        onChange={onModeChange}
        tabs={[
          { id: 'login', label: 'Log in' },
          { id: 'signup', label: 'Sign up' },
        ]}
      />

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

import { useEffect, useRef, useState } from 'react';
import AuthCard from '../components/AuthCard';
import Icon from '../components/Icon';
import { GhostButton, GlowButton, cx } from '../components/ui';
import { useNavigate } from 'react-router-dom';

const HEADLINE = ['Manage', 'Your', 'Lectures', 'with'];
const SEGMENTS = Array.from({ length: 14 }, (_, i) => i);

/** Public landing page. "Get started" opens the log in / sign up card on top of the page. */
export default function Landing() {
  const navigate = useNavigate();
  const [mode, setMode] = useState(null); // null = closed, otherwise "login" | "signup"
  const opener = useRef(null);

  const open = (m) => (e) => {
    opener.current = e.currentTarget;
    setMode(m);
  };
  const close = () => {
    setMode(null);
    opener.current?.focus?.();
  };

  // Esc closes the card, and the page behind it does not scroll.
  useEffect(() => {
    if (!mode) return undefined;
    const onKey = (e) => e.key === 'Escape' && close();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [mode]);

  useEffect(() => {
    const previous = document.title;
    document.title = 'Trackify: manage your lectures';
    return () => { document.title = previous; };
  }, []);

  return (
    <div className="bk-landing">
      <div className="bk-landing__orb" aria-hidden="true" />
      <div className="bk-landing__grid" aria-hidden="true" />

      <header className="bk-landing__nav">
        <div className="bk-logo">
          <span className="bk-logo__mark"><Icon name="check" size={16} stroke={3} /></span>
          <span className="bk-logo__word">trackify</span>
        </div>
        <GhostButton size="sm" onClick={open('login')}>Log in</GhostButton>
      </header>

      <main className="bk-landing__hero">
        <span className="bk-landing__badge">
          <Icon name="play" size={11} /> Built for YouTube lectures
        </span>

        <h1 className="bk-landing__title" aria-label="Manage Your Lectures with Trackify">
          {HEADLINE.map((w, i) => (
            <span key={w} className="bk-landing__word" style={{ '--d': `${0.15 + i * 0.09}s` }} aria-hidden="true">{w}</span>
          ))}
          <span className="bk-landing__word bk-landing__word--brand" style={{ '--d': `${0.15 + HEADLINE.length * 0.09}s` }} aria-hidden="true">Trackify</span>
        </h1>

        <p className="bk-landing__sub">
          Add the videos and playlists you need to get through, study them without distractions, and see every lecture cleared.
        </p>

        <div className="bk-landing__cta">
          <GlowButton size="lg" onClick={open('signup')}>
            Get Started <Icon name="arrow" size={16} stroke={2.25} />
          </GlowButton>
        </div>

        <div className="bk-landing__strip" aria-hidden="true">
          {SEGMENTS.map((i) => (
            <span key={i} className={cx('bk-landing__seg', i < 9 && 'is-on')} style={{ '--i': i }} />
          ))}
        </div>

        <ul className="bk-landing__points">
          <li><Icon name="play" size={13} /> Study from YouTube</li>
          <li><Icon name="focus" size={13} /> Without distractions</li>
          <li><Icon name="bolt" size={13} /> Earn XP and streaks</li>
        </ul>
      </main>

      {mode && (
        <div className="bk-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
          <div className="bk-landing__auth" role="dialog" aria-modal="true" aria-label={mode === 'signup' ? 'Create your account' : 'Log in'}>
            <button type="button" className="bk-landing__close" aria-label="Close" onClick={close}>
              <Icon name="x" size={14} stroke={2.25} />
            </button>
            <AuthCard mode={mode} onModeChange={setMode} onDone={() => navigate('/dashboard', { replace: true })} />
          </div>
        </div>
      )}
    </div>
  );
}

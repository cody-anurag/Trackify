import { useNavigate, useSearchParams } from 'react-router-dom';
import AuthCard from '../components/AuthCard';
import Icon from '../components/Icon';

const NOTICES = {
  google_failed: 'Google sign-in did not work. Please try again.',
  google_cancelled: 'Google sign-in was cancelled.',
  google_unverified: 'Your Google email address is not verified, so it cannot be used.',
  google_unavailable: 'Google sign-in is not available right now.',
};

/** Standalone /login and /signup pages. `mode` is "login" or "signup". */
export default function AuthPage({ mode }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  return (
    <div className="bk-auth">
      <AuthCard
        mode={mode}
        onModeChange={(id) => navigate(id === 'signup' ? '/signup' : '/login', { replace: true })}
        onDone={() => navigate('/dashboard', { replace: true })}
        notice={NOTICES[params.get('error')] ?? ''}
      />
      <div className="bk-auth__points" aria-hidden="true">
        <span><Icon name="play" size={12} /> Study from YouTube</span>
        <span><Icon name="focus" size={12} /> Without distractions</span>
        <span><Icon name="bolt" size={12} /> Earn XP and streaks</span>
      </div>
    </div>
  );
}

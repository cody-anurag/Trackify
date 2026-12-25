import { useNavigate } from 'react-router-dom';
import AuthCard from '../components/AuthCard';
import Icon from '../components/Icon';

/** Standalone /login and /signup pages. `mode` is "login" or "signup". */
export default function AuthPage({ mode }) {
  const navigate = useNavigate();
  return (
    <div className="bk-auth">
      <AuthCard
        mode={mode}
        onModeChange={(id) => navigate(id === 'signup' ? '/signup' : '/login', { replace: true })}
        onDone={() => navigate('/dashboard', { replace: true })}
      />
      <div className="bk-auth__points" aria-hidden="true">
        <span><Icon name="play" size={12} /> Study from YouTube</span>
        <span><Icon name="focus" size={12} /> Without distractions</span>
        <span><Icon name="bolt" size={12} /> Earn XP and streaks</span>
      </div>
    </div>
  );
}

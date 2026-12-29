import { Navigate, Route, Routes } from 'react-router-dom';
import AppShell from './components/AppShell';
import { GhostButton, PageLoader } from './components/ui';
import { useAuth } from './context/AuthContext';
import ActivityPage from './pages/ActivityPage';
import AuthPage from './pages/AuthPage';
import Dashboard from './pages/Dashboard';
import FocusPage from './pages/FocusPage';
import Landing from './pages/Landing';
import GoalsPage from './pages/GoalsPage';
import Library from './pages/Library';
import VerifyEmail, { VerifyGate } from './pages/VerifyEmail';
import SubjectPage from './pages/SubjectPage';
import WatchPage from './pages/WatchPage';

function Gate({ children, need }) {
  const { status, retry, user, authConfig } = useAuth();
  if (status === 'loading') return <PageLoader />;
  if (status === 'offline') {
    return (
      <div className="bk-center" style={{ flexDirection: 'column', gap: 16, textAlign: 'center', padding: 24 }}>
        <p className="bk-sub">Cannot reach the server. Check that it is running and try again.</p>
        <GhostButton onClick={retry}>Try again</GhostButton>
      </div>
    );
  }
  const authed = status === 'authed';
  if (need === 'user' && !authed) return <Navigate to="/login" replace />;
  if (need === 'guest' && authed) return <Navigate to="/dashboard" replace />;
  if (need === 'user' && authConfig.verificationRequired && user && !user.emailVerified) return <VerifyGate />;
  return children;
}

/** "/" shows the landing page to visitors and sends signed-in users straight to the dashboard. */
function Home() {
  const { status } = useAuth();
  if (status === 'loading') return <PageLoader />;
  if (status === 'authed') return <Navigate to="/dashboard" replace />;
  return <Landing />;
}

export default function App() {
  return (
    <div className="bk-app">
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/login" element={<Gate need="guest"><AuthPage mode="login" /></Gate>} />
        <Route path="/signup" element={<Gate need="guest"><AuthPage mode="signup" /></Gate>} />
        <Route element={<Gate need="user"><AppShell /></Gate>}>
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="library" element={<Library />} />
          <Route path="library/:subjectId" element={<SubjectPage />} />
          <Route path="library/:subjectId/:videoId" element={<WatchPage />} />
          <Route path="goals" element={<GoalsPage />} />
          <Route path="focus" element={<FocusPage />} />
          <Route path="activity" element={<ActivityPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
}

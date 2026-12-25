import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { AddVideoProvider } from '../context/AddVideoContext';
import { useAuth } from '../context/AuthContext';
import { DataProvider } from '../context/DataContext';
import Icon from './Icon';
import { Card, ProgressBar, cx } from './ui';

const NAV = [
  { to: '/dashboard', label: 'Dashboard', icon: 'grid', end: true },
  { to: '/library', label: 'Library', icon: 'layers', count: true },
  { to: '/goals', label: 'Daily goals', icon: 'target' },
  { to: '/focus', label: 'Focus timer', icon: 'timer' },
  { to: '/activity', label: 'Activity', icon: 'pulse' },
];

function ProfileMenu({ user }) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="bk-menu" ref={ref}>
      <div className="bk-ring" style={{ '--pct': `${user.levelPct}%` }}>
        <button type="button" className="bk-avatar" aria-haspopup="menu" aria-expanded={open} aria-label={`Profile menu, level ${user.level}`} onClick={() => setOpen((o) => !o)}>
          {user.initials}
        </button>
      </div>
      {open && (
        <div className="bk-menu__panel" role="menu">
          <div className="bk-menu__who">
            <div className="bk-menu__name">{user.name}</div>
            <div className="bk-menu__mail">{user.email}</div>
          </div>
          <button
            type="button"
            role="menuitem"
            className="bk-menu__item"
            onClick={async () => {
              setOpen(false);
              await logout();
              navigate('/login');
            }}
          >
            <Icon name="logout" size={16} /> Log out
          </button>
        </div>
      )}
    </div>
  );
}

function Header({ user }) {
  const active = user.streak.current > 0;
  return (
    <header className="bk-header">
      <Link to="/dashboard" className="bk-logo" aria-label="Trackify home">
        <span className="bk-logo__mark">
          <Icon name="check" size={16} stroke={3} />
        </span>
        <span className="bk-logo__word">trackify</span>
      </Link>
      <div className="bk-header__right">
        <div className="bk-streak" title={user.streak.studiedToday ? 'You studied today' : 'Study today to keep your streak'}>
          <Icon name="flame" size={14} stroke={2} className={cx('bk-flame', !active && 'bk-flame--off')} />
          <span>{user.streak.current}</span>
          <span className="bk-streak__label">day streak</span>
        </div>
        <ProfileMenu user={user} />
      </div>
    </header>
  );
}

function LevelCard({ user }) {
  return (
    <Card className="bk-level">
      <div className="bk-level__row">
        <div className="bk-level__tile">
          <span className="bk-glow-text">{user.level}</span>
        </div>
        <div>
          <div className="bk-level__name">Level {user.level} · {user.levelTitle}</div>
          <div className="bk-level__xp">{user.xp.toLocaleString()} XP</div>
        </div>
      </div>
      <ProgressBar pct={user.levelPct} label="Progress to next level" />
      <span className="bk-caption">{user.xpToNext} XP to Level {user.level + 1}</span>
    </Card>
  );
}

/** Header + sidebar + content frame for every signed-in screen. */
export default function AppShell() {
  const { user } = useAuth();
  return (
    <DataProvider>
      <AddVideoProvider>
        <div className="bk-shell">
          <Header user={user} />
          <div className="bk-body">
            <aside className="bk-sidebar">
              <nav className="bk-nav" aria-label="Main">
                <span className="bk-nav__label">MENU</span>
                {NAV.map((item) => (
                  <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => cx('bk-nav__link', isActive && 'is-active')}>
                    <Icon name={item.icon} />
                    <span className="bk-nav__text">{item.label}</span>
                    {item.count && user.pendingVideos > 0 && <span className="bk-nav__count">{user.pendingVideos}</span>}
                  </NavLink>
                ))}
              </nav>
              <LevelCard user={user} />
            </aside>
            <main className="bk-main">
              <div className="bk-main__inner">
                <Outlet />
              </div>
            </main>
          </div>
        </div>
      </AddVideoProvider>
    </DataProvider>
  );
}

import { getStreak } from './streak.js';
import { levelInfo } from './xp.js';

const initialsOf = (name) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || '?';

/** The public shape of a user, with level and streak. Used by every screen's header and sidebar. */
export async function userSummary(db, userId, today) {
  const u = await db.get('SELECT id, name, email, xp, timezone, email_verified_at, created_at FROM users WHERE id = ?', userId);
  if (!u) return null;
  const streak = await getStreak(db, userId, today);
  const pendingRow = await db.get('SELECT COUNT(*) AS n FROM videos WHERE user_id = ? AND completed_at IS NULL', userId);
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    emailVerified: Boolean(u.email_verified_at),
    initials: initialsOf(u.name),
    xp: u.xp,
    ...levelInfo(u.xp),
    streak: { current: streak.current, longest: streak.longest, studiedToday: streak.studiedToday },
    pendingVideos: pendingRow.n,
  };
}

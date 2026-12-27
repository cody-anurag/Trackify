import { LEVEL_TITLES, XP_PER_LEVEL } from '../constants.js';

export function levelInfo(xp) {
  const level = Math.floor(xp / XP_PER_LEVEL) + 1;
  const into = xp % XP_PER_LEVEL;
  const title = [...LEVEL_TITLES].reverse().find((t) => level >= t.from)?.title ?? 'Beginner';
  return { level, levelTitle: title, levelPct: Math.round((into / XP_PER_LEVEL) * 100), xpToNext: XP_PER_LEVEL - into };
}

/** Adds to today's counters (creates the row when missing). */
export async function bumpDaily(db, userId, day, { videos = 0, watchSec = 0, xp = 0, goals = 0, focusSec = 0 }) {
  await db.run(
    `INSERT INTO daily_stats (user_id, day, videos_completed, watch_sec, xp, goals_completed, focus_sec)
     VALUES (@userId, @day, @videos, @watchSec, @xp, @goals, @focusSec)
     ON CONFLICT (user_id, day) DO UPDATE SET
       videos_completed = videos_completed + excluded.videos_completed,
       watch_sec        = watch_sec        + excluded.watch_sec,
       xp               = xp               + excluded.xp,
       goals_completed  = goals_completed  + excluded.goals_completed,
       focus_sec        = focus_sec        + excluded.focus_sec`,
    { userId, day, videos, watchSec, xp, goals, focusSec },
  );
}

/**
 * Gives XP at most once per (user, kind, refKey). Returns the XP actually awarded (0 when already given).
 * Must be called inside a transaction together with the change that earned it.
 */
export async function awardXp(db, { userId, kind, refKey, title, subjectName = null, subjectColor = null, xp, day, now }) {
  const inserted = await db.run(
    `INSERT OR IGNORE INTO xp_events (user_id, kind, ref_key, title, subject_name, subject_color, xp, day, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    userId, kind, refKey, title, subjectName, subjectColor, xp, day, now.toISOString(),
  );
  if (inserted.changes === 0) return 0;
  await db.run('UPDATE users SET xp = xp + ? WHERE id = ?', xp, userId);
  await bumpDaily(db, userId, day, { xp });
  return xp;
}

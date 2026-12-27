import { Router } from 'express';
import { MAX_GOALS_PER_DAY, XP_PER_GOAL, XP_PER_VIDEO } from '../constants.js';
import { getStreak } from '../services/streak.js';
import { addDays, monthDayLabel, weekdayLabel } from '../time.js';

/** Buckets of "videos completed": 7 days, 30 days, or 13 weeks (for 90). */
async function buildChart(db, userId, today, range) {
  const rows = await db.all('SELECT day, videos_completed AS n FROM daily_stats WHERE user_id = ? AND day >= ? AND day <= ?', userId, addDays(today, -(range - 1)), today);
  const perDay = new Map(rows.map((r) => [r.day, r.n]));

  let buckets;
  if (range === 90) {
    buckets = Array.from({ length: 13 }, (_, i) => {
      const end = addDays(today, -7 * (12 - i));
      const start = addDays(end, -6);
      let value = 0;
      for (let d = 0; d < 7; d += 1) value += perDay.get(addDays(start, d)) ?? 0;
      return { date: end, label: i === 12 ? 'Now' : monthDayLabel(start), value };
    });
  } else {
    buckets = Array.from({ length: range }, (_, i) => {
      const day = addDays(today, i - (range - 1));
      const isToday = i === range - 1;
      const label = range === 7 ? (isToday ? 'Today' : weekdayLabel(day)) : String(Number(day.slice(8, 10)));
      return { date: day, label, value: perDay.get(day) ?? 0 };
    });
  }
  return { range, buckets, total: buckets.reduce((sum, b) => sum + b.value, 0) };
}

export function statsRoutes({ db }) {
  const router = Router();

  router.get('/dashboard', async (req, res) => {
    const userId = req.userId;
    const today = req.today;
    const range = [7, 30, 90].includes(Number(req.query.range)) ? Number(req.query.range) : 7;

    const totals = await db.get('SELECT COUNT(*) AS total, COALESCE(SUM(completed_at IS NOT NULL), 0) AS completed FROM videos WHERE user_id = ?', userId);
    const sumDays = async (from, to) =>
      (await db.get('SELECT COALESCE(SUM(videos_completed), 0) AS n FROM daily_stats WHERE user_id = ? AND day >= ? AND day <= ?', userId, from, to)).n;
    const thisWeek = await sumDays(addDays(today, -6), today);
    const lastWeek = await sumDays(addDays(today, -13), addDays(today, -7));

    const upNext = (
      await db.all(
        `SELECT * FROM (
           SELECT v.id, v.subject_id, v.title, v.thumbnail_url, v.duration_sec, v.watched_sec, v.last_watched_at,
                  s.name AS subject_name, s.color,
                  ROW_NUMBER() OVER (PARTITION BY v.subject_id ORDER BY (v.last_watched_at IS NULL), v.last_watched_at DESC, v.position) AS rn
           FROM videos v JOIN subjects s ON s.id = v.subject_id
           WHERE v.user_id = ? AND v.completed_at IS NULL
         ) WHERE rn = 1
         ORDER BY (last_watched_at IS NULL), last_watched_at DESC, subject_id
         LIMIT 4`,
        userId,
      )
    ).map((r) => ({
        id: r.id,
        subjectId: r.subject_id,
        subjectName: r.subject_name,
        color: r.color,
        title: r.title,
        thumbnailUrl: r.thumbnail_url,
        durationSec: r.duration_sec,
        watchedSec: r.watched_sec,
        xp: XP_PER_VIDEO,
      }));

    const subjects = (
      await db.all(
        `SELECT s.id, s.name, s.color, COUNT(v.id) AS total, COALESCE(SUM(v.completed_at IS NOT NULL), 0) AS completed
         FROM subjects s LEFT JOIN videos v ON v.subject_id = s.id
         WHERE s.user_id = ? GROUP BY s.id ORDER BY s.created_at DESC, s.id DESC LIMIT 5`,
        userId,
      )
    ).map((s) => ({ ...s, pct: s.total ? Math.round((s.completed / s.total) * 100) : 0 }));

    const goalRow = await db.get('SELECT COUNT(*) AS total, COALESCE(SUM(completed_at IS NOT NULL), 0) AS done FROM goals WHERE user_id = ? AND day = ?', userId, today);
    const goals = (await db.all('SELECT id, title, completed_at FROM goals WHERE user_id = ? AND day = ? ORDER BY id', userId, today)).map((g) => ({ id: g.id, title: g.title, completed: Boolean(g.completed_at) }));

    const streak = await getStreak(db, userId, today);

    res.json({
      today,
      hasVideos: totals.total > 0,
      totals: {
        completed: totals.completed,
        pending: totals.total - totals.completed,
        pct: totals.total ? Math.round((totals.completed / totals.total) * 100) : 0,
        deltaWeek: thisWeek - lastWeek,
      },
      streak: { current: streak.current, longest: streak.longest, studiedToday: streak.studiedToday, last7: streak.last7 },
      chart: await buildChart(db, userId, today, range),
      upNext,
      subjects,
      goals: { total: goalRow.total, done: goalRow.done, items: goals, xpPerGoal: XP_PER_GOAL, limit: MAX_GOALS_PER_DAY },
    });
  });

  router.get('/activity', async (req, res) => {
    const userId = req.userId;
    const today = req.today;
    const weekFrom = addDays(today, -6);

    const week = await db.get(
      'SELECT COALESCE(SUM(videos_completed), 0) AS videos, COALESCE(SUM(xp), 0) AS xp, COALESCE(SUM(focus_sec), 0) AS focusSec FROM daily_stats WHERE user_id = ? AND day >= ? AND day <= ?',
      userId,
      weekFrom,
      today,
    );
    const streak = await getStreak(db, userId, today);

    const heatmap = await db.all(
      'SELECT day AS date, videos_completed AS count FROM daily_stats WHERE user_id = ? AND day >= ? AND day <= ? AND videos_completed > 0 ORDER BY day',
      userId,
      addDays(today, -300),
      today,
    );

    const events = (
      await db.all('SELECT id, kind, title, subject_name, xp, created_at FROM xp_events WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 30', userId)
    ).map((e) => ({ id: e.id, kind: e.kind, title: e.title, subjectName: e.subject_name, xp: e.xp, createdAt: e.created_at }));

    const subjectXp = await db.all(
      `SELECT subject_name AS name, MAX(subject_color) AS color, SUM(xp) AS xp
         FROM xp_events WHERE user_id = ? AND kind = 'video' GROUP BY subject_name ORDER BY xp DESC LIMIT 8`,
      userId,
    );

    res.json({
      today,
      stats: { videosThisWeek: week.videos, xpThisWeek: week.xp, focusMinThisWeek: Math.round(week.focusSec / 60), currentStreak: streak.current, longestStreak: streak.longest },
      heatmap,
      events,
      subjectXp,
    });
  });

  return router;
}

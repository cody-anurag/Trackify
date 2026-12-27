import { Router } from 'express';
import { z } from 'zod';
import { POMODORO_GRACE_SEC, POMODORO_MAX_MIN, POMODORO_MIN_MIN, XP_PER_POMODORO } from '../constants.js';
import { badRequest, conflict, notFound } from '../errors.js';
import { idParam, parse } from '../middleware/validate.js';
import { userSummary } from '../services/users.js';
import { awardXp, bumpDaily } from '../services/xp.js';

const startSchema = z.object({
  durationMin: z
    .number({ error: 'Choose how long the block should be.' })
    .int('Use whole minutes.')
    .min(POMODORO_MIN_MIN, `A study block is at least ${POMODORO_MIN_MIN} minutes.`)
    .max(POMODORO_MAX_MIN, `A study block is at most ${POMODORO_MAX_MIN} minutes.`),
  label: z.string().trim().max(80, 'Keep the name under 80 characters.').optional(),
  subjectId: z.number().int().positive().nullable().optional(),
});

const SELECT = `SELECT p.*, s.name AS subject_name, s.color AS subject_color
                FROM pomodoro_sessions p LEFT JOIN subjects s ON s.id = p.subject_id`;

const dto = (p) => ({
  id: p.id,
  label: p.label,
  subjectId: p.subject_id,
  subjectName: p.subject_name ?? null,
  color: p.subject_color ?? null,
  durationMin: p.duration_min,
  status: p.status,
  startedAt: p.started_at,
  endsAt: p.ends_at,
  completedAt: p.completed_at,
});

export function pomodoroRoutes({ db }) {
  const router = Router();

  const owned = async (userId, id) => {
    const row = await db.get(`${SELECT} WHERE p.id = ? AND p.user_id = ?`, id, userId);
    if (!row) throw notFound('Study block not found.');
    return row;
  };

  router.get('/', async (req, res) => {
    const userId = req.userId;
    const active = await db.get(`${SELECT} WHERE p.user_id = ? AND p.status = 'running'`, userId);
    const today = await db.get('SELECT focus_sec AS focusSec FROM daily_stats WHERE user_id = ? AND day = ?', userId, req.today);
    const doneToday = (await db.get("SELECT COUNT(*) AS n FROM xp_events WHERE user_id = ? AND kind = 'pomodoro' AND day = ?", userId, req.today)).n;
    const recent = (
      await db.all(`${SELECT} WHERE p.user_id = ? AND p.status = 'completed' ORDER BY p.completed_at DESC, p.id DESC LIMIT 8`, userId)
    ).map(dto);
    res.json({
      now: req.now.toISOString(),
      active: active ? dto(active) : null,
      today: { blocks: doneToday, focusMin: Math.round((today?.focusSec ?? 0) / 60) },
      recent,
      rules: { minMin: POMODORO_MIN_MIN, maxMin: POMODORO_MAX_MIN, xp: XP_PER_POMODORO },
    });
  });

  router.post('/', async (req, res) => {
    const { durationMin, label, subjectId } = parse(startSchema, req.body);
    const userId = req.userId;

    let subject = null;
    if (subjectId) {
      subject = await db.get('SELECT id, name FROM subjects WHERE id = ? AND user_id = ?', subjectId, userId);
      if (!subject) throw badRequest('Choose one of your subjects.');
    }
    const name = label || subject?.name || 'Study block';
    const endsAt = new Date(req.now.getTime() + durationMin * 60_000);

    const id = await db.transaction(async (tx) => {
      const running = await tx.get("SELECT id FROM pomodoro_sessions WHERE user_id = ? AND status = 'running'", userId);
      if (running) throw conflict('You already have a study block running.');
      const info = await tx.run(
        `INSERT INTO pomodoro_sessions (user_id, subject_id, label, duration_min, status, started_at, ends_at)
             VALUES (?, ?, ?, ?, 'running', ?, ?)`,
        userId,
        subject?.id ?? null,
        name,
        durationMin,
        req.now.toISOString(),
        endsAt.toISOString(),
      );
      return Number(info.lastInsertRowid);
    });

    res.status(201).json({ now: req.now.toISOString(), session: dto(await owned(userId, id)) });
  });

  router.post('/:id/complete', async (req, res) => {
    const id = idParam(req.params.id);
    const userId = req.userId;
    const session = await owned(userId, id);

    const xpAwarded = await db.transaction(async (tx) => {
      if (session.status === 'completed') return 0; // idempotent
      if (session.status === 'cancelled') throw conflict('This study block was cancelled.');
      const remainingMs = new Date(session.ends_at).getTime() - req.now.getTime();
      if (remainingMs > POMODORO_GRACE_SEC * 1000) throw badRequest("This study block isn't finished yet.");

      const done = await tx.run("UPDATE pomodoro_sessions SET status = 'completed', completed_at = ? WHERE id = ? AND status = 'running'", req.now.toISOString(), id);
      if (done.changes === 0) return 0; // another request completed it first
      await bumpDaily(tx, userId, req.today, { focusSec: session.duration_min * 60 });
      return awardXp(tx, {
        userId,
        kind: 'pomodoro',
        refKey: `pomodoro-${id}`,
        title: session.label,
        subjectName: session.subject_name,
        subjectColor: session.subject_color,
        xp: XP_PER_POMODORO,
        day: req.today,
        now: req.now,
      });
    });

    res.json({ session: dto(await owned(userId, id)), xpAwarded, user: await userSummary(db, userId, req.today) });
  });

  router.post('/:id/cancel', async (req, res) => {
    const id = idParam(req.params.id);
    const session = await owned(req.userId, id);
    if (session.status === 'completed') throw conflict('This study block is already completed.');
    await db.run("UPDATE pomodoro_sessions SET status = 'cancelled' WHERE id = ? AND status = 'running'", id);
    res.json({ session: dto(await owned(req.userId, id)) });
  });

  return router;
}

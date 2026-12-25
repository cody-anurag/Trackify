import { Router } from 'express';
import { z } from 'zod';
import { MAX_GOALS_PER_DAY, XP_PER_GOAL } from '../constants.js';
import { badRequest, conflict, notFound } from '../errors.js';
import { idParam, parse } from '../middleware/validate.js';
import { userSummary } from '../services/users.js';
import { awardXp, bumpDaily } from '../services/xp.js';
import { addDays } from '../time.js';

const createSchema = z.object({
  title: z.string({ error: 'Write your goal.' }).trim().min(1, 'Write your goal.').max(120, 'Keep the goal under 120 characters.'),
});

const dto = (g) => ({ id: g.id, title: g.title, completed: Boolean(g.completed_at), completedAt: g.completed_at });

export function goalRoutes({ db }) {
  const router = Router();

  const owned = (userId, id) => {
    const goal = db.prepare('SELECT * FROM goals WHERE id = ? AND user_id = ?').get(id, userId);
    if (!goal) throw notFound('Goal not found.');
    return goal;
  };

  router.get('/', (req, res) => {
    const goals = db.prepare('SELECT * FROM goals WHERE user_id = ? AND day = ? ORDER BY id').all(req.userId, req.today).map(dto);
    const from = addDays(req.today, -7);
    const history = db
      .prepare(
        `SELECT day, COUNT(*) AS total, SUM(completed_at IS NOT NULL) AS done
         FROM goals WHERE user_id = ? AND day >= ? AND day < ? GROUP BY day ORDER BY day DESC`,
      )
      .all(req.userId, from, req.today)
      .map((r) => ({ day: r.day, total: r.total, done: r.done }));
    res.json({ day: req.today, goals, history, limit: MAX_GOALS_PER_DAY, xpPerGoal: XP_PER_GOAL });
  });

  router.post('/', (req, res) => {
    const { title } = parse(createSchema, req.body);
    const goal = db.transaction(() => {
      const count = db.prepare('SELECT COUNT(*) AS n FROM goals WHERE user_id = ? AND day = ?').get(req.userId, req.today).n;
      if (count >= MAX_GOALS_PER_DAY) throw conflict(`You can set up to ${MAX_GOALS_PER_DAY} goals per day.`);
      const info = db.prepare('INSERT INTO goals (user_id, day, title, created_at) VALUES (?, ?, ?, ?)').run(req.userId, req.today, title, req.now.toISOString());
      return db.prepare('SELECT * FROM goals WHERE id = ?').get(info.lastInsertRowid);
    })();
    res.status(201).json({ goal: dto(goal) });
  });

  router.post('/:id/complete', (req, res) => {
    const id = idParam(req.params.id);
    const goal = owned(req.userId, id);
    if (goal.day !== req.today) throw badRequest("Only today's goals can be cleared.");

    const xpAwarded = db.transaction(() => {
      if (goal.completed_at) return 0;
      db.prepare('UPDATE goals SET completed_at = ? WHERE id = ?').run(req.now.toISOString(), id);
      bumpDaily(db, req.userId, req.today, { goals: 1 });
      return awardXp(db, { userId: req.userId, kind: 'goal', refKey: `goal-${id}`, title: goal.title, xp: XP_PER_GOAL, day: req.today, now: req.now });
    })();

    res.json({ goal: dto(owned(req.userId, id)), xpAwarded, user: userSummary(db, req.userId, req.today) });
  });

  router.delete('/:id', (req, res) => {
    const id = idParam(req.params.id);
    const goal = owned(req.userId, id);
    if (goal.completed_at) throw conflict('Cleared goals cannot be deleted.');
    db.prepare('DELETE FROM goals WHERE id = ?').run(id);
    res.status(204).end();
  });

  return router;
}

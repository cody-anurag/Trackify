import { Router } from 'express';
import { z } from 'zod';
import { XP_PER_VIDEO } from '../constants.js';
import { notFound } from '../errors.js';
import { idParam, parse } from '../middleware/validate.js';
import { videoDto } from '../services/library.js';
import { userSummary } from '../services/users.js';
import { awardXp, bumpDaily } from '../services/xp.js';

const progressSchema = z.object({
  watchedSec: z.number({ error: 'watchedSec is required.' }).finite().min(0).max(172_800),
  durationSec: z.number().finite().min(0).max(172_800).optional(),
  deltaSec: z.number().finite().min(0).optional(),
});

/** Watch time that can be credited in a single progress report. */
const MAX_DELTA_SEC = 120;

export function videoRoutes({ db, config }) {
  const router = Router();

  const owned = async (userId, id, conn = db) => {
    const video = await conn.get(
      `SELECT v.*, s.name AS subject_name, s.color AS subject_color
         FROM videos v JOIN subjects s ON s.id = v.subject_id WHERE v.id = ? AND v.user_id = ?`,
      id,
      userId,
    );
    if (!video) throw notFound('Video not found.');
    return video;
  };

  router.put('/:id/progress', async (req, res) => {
    const id = idParam(req.params.id);
    const body = parse(progressSchema, req.body);
    const video = await owned(req.userId, id);

    await db.transaction(async (tx) => {
      const delta = Math.min(Math.round(body.deltaSec ?? 0), MAX_DELTA_SEC);
      if (delta > 0) await bumpDaily(tx, req.userId, req.today, { watchSec: delta });

      if (video.completed_at) return;
      let duration = video.duration_sec;
      if (duration === 0 && body.durationSec && body.durationSec > 0) duration = Math.round(body.durationSec);
      const watched = Math.min(Math.max(video.watched_sec, Math.round(body.watchedSec)), duration > 0 ? duration : Number.MAX_SAFE_INTEGER);
      await tx.run('UPDATE videos SET watched_sec = ?, duration_sec = ?, last_watched_at = ? WHERE id = ?', watched, duration, req.now.toISOString(), id);
    });

    res.json({ video: videoDto(await owned(req.userId, id)) });
  });

  router.post('/:id/complete', async (req, res) => {
    const id = idParam(req.params.id);
    const video = await owned(req.userId, id);

    const outcome = await db.transaction(async (tx) => {
      // The conditional update makes a double click or two tabs count once: only one request sees changes = 1.
      const done = await tx.run(
        'UPDATE videos SET completed_at = ?, watched_sec = MAX(watched_sec, duration_sec), last_watched_at = ? WHERE id = ? AND completed_at IS NULL',
        req.now.toISOString(),
        req.now.toISOString(),
        id,
      );
      const first = done.changes > 0;
      let xpAwarded = 0;
      if (first) {
        await bumpDaily(tx, req.userId, req.today, { videos: 1 });
        xpAwarded = await awardXp(tx, {
          userId: req.userId,
          kind: 'video',
          refKey: video.youtube_id,
          title: video.title,
          subjectName: video.subject_name,
          subjectColor: video.subject_color,
          xp: XP_PER_VIDEO,
          day: req.today,
          now: req.now,
        });
      }
      return { first, xpAwarded };
    });

    const next = await db.get('SELECT id FROM videos WHERE subject_id = ? AND completed_at IS NULL AND position > ? ORDER BY position LIMIT 1', video.subject_id, video.position);

    res.json({
      alreadyCompleted: !outcome.first,
      xpAwarded: outcome.xpAwarded,
      nextVideoId: next?.id ?? null,
      video: videoDto(await owned(req.userId, id)),
      user: await userSummary(db, req.userId, req.today),
    });
  });

  router.delete('/:id', async (req, res) => {
    const id = idParam(req.params.id);
    await owned(req.userId, id);
    await db.run('DELETE FROM videos WHERE id = ?', id);
    res.status(204).end();
  });

  return router;
}

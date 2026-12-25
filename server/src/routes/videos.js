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

  const owned = (userId, id) => {
    const video = db
      .prepare(
        `SELECT v.*, s.name AS subject_name, s.color AS subject_color
         FROM videos v JOIN subjects s ON s.id = v.subject_id WHERE v.id = ? AND v.user_id = ?`,
      )
      .get(id, userId);
    if (!video) throw notFound('Video not found.');
    return video;
  };

  router.put('/:id/progress', (req, res) => {
    const id = idParam(req.params.id);
    const body = parse(progressSchema, req.body);
    const video = owned(req.userId, id);

    db.transaction(() => {
      const delta = Math.min(Math.round(body.deltaSec ?? 0), MAX_DELTA_SEC);
      if (delta > 0) bumpDaily(db, req.userId, req.today, { watchSec: delta });

      if (video.completed_at) return;
      let duration = video.duration_sec;
      if (duration === 0 && body.durationSec && body.durationSec > 0) duration = Math.round(body.durationSec);
      const watched = Math.min(Math.max(video.watched_sec, Math.round(body.watchedSec)), duration > 0 ? duration : Number.MAX_SAFE_INTEGER);
      db.prepare('UPDATE videos SET watched_sec = ?, duration_sec = ?, last_watched_at = ? WHERE id = ?').run(watched, duration, req.now.toISOString(), id);
    })();

    res.json({ video: videoDto(owned(req.userId, id)) });
  });

  router.post('/:id/complete', (req, res) => {
    const id = idParam(req.params.id);
    const video = owned(req.userId, id);

    const outcome = db.transaction(() => {
      const first = !video.completed_at;
      let xpAwarded = 0;
      if (first) {
        db.prepare('UPDATE videos SET completed_at = ?, watched_sec = MAX(watched_sec, duration_sec), last_watched_at = ? WHERE id = ?').run(
          req.now.toISOString(),
          req.now.toISOString(),
          id,
        );
        bumpDaily(db, req.userId, req.today, { videos: 1 });
        xpAwarded = awardXp(db, {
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
    })();

    const next = db
      .prepare('SELECT id FROM videos WHERE subject_id = ? AND completed_at IS NULL AND position > ? ORDER BY position LIMIT 1')
      .get(video.subject_id, video.position);

    res.json({
      alreadyCompleted: !outcome.first,
      xpAwarded: outcome.xpAwarded,
      nextVideoId: next?.id ?? null,
      video: videoDto(owned(req.userId, id)),
      user: userSummary(db, req.userId, req.today),
    });
  });

  router.delete('/:id', (req, res) => {
    const id = idParam(req.params.id);
    owned(req.userId, id);
    db.prepare('DELETE FROM videos WHERE id = ?').run(id);
    res.status(204).end();
  });

  return router;
}

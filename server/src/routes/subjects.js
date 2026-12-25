import { Router } from 'express';
import { z } from 'zod';
import { MAX_SUBJECTS_PER_USER, MAX_VIDEOS_PER_SUBJECT, SUBJECT_COLORS } from '../constants.js';
import { conflict, notFound } from '../errors.js';
import { idParam, parse } from '../middleware/validate.js';
import { listSubjects, videoDto } from '../services/library.js';

const nameSchema = z.string({ error: 'Enter a subject name.' }).trim().min(1, 'Enter a subject name.').max(60, 'Subject name is too long (60 characters max).');
const importSchema = z.object({
  subjectName: nameSchema,
  url: z.string({ error: 'Paste a YouTube link.' }).trim().min(1, 'Paste a YouTube link.').max(500, 'That link is too long.'),
});
const linkSchema = importSchema.pick({ url: true });
const renameSchema = z.object({ name: nameSchema });

export function subjectRoutes({ db, youtube }) {
  const router = Router();

  const owned = (userId, id) => {
    const subject = db.prepare('SELECT id, name, color FROM subjects WHERE id = ? AND user_id = ?').get(id, userId);
    if (!subject) throw notFound('Subject not found.');
    return subject;
  };

  /** Inserts the resolved videos at the end of a subject. Call inside a transaction. */
  const insertVideos = (userId, subjectId, resolved, now) => {
    const stats = db.prepare('SELECT COUNT(*) AS n, COALESCE(MAX(position), 0) AS maxPos FROM videos WHERE subject_id = ?').get(subjectId);
    let position = stats.maxPos;
    let total = stats.n;
    let added = 0;
    let skipped = 0;
    let limited = false;
    const insert = db.prepare(
      `INSERT OR IGNORE INTO videos (subject_id, user_id, youtube_id, title, channel, thumbnail_url, duration_sec, position, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const v of resolved.videos) {
      if (total >= MAX_VIDEOS_PER_SUBJECT) {
        limited = true;
        break;
      }
      position += 1;
      const info = insert.run(subjectId, userId, v.youtubeId, v.title.slice(0, 300), v.channel.slice(0, 120), v.thumbnailUrl, v.durationSec, position, now.toISOString());
      if (info.changes === 0) {
        position -= 1;
        skipped += 1;
      } else {
        added += 1;
        total += 1;
      }
    }
    return { added, skipped, limited };
  };

  const respond = (res, userId, resolved, result) => {
    const subject = listSubjects(db, userId).find((s) => s.id === result.subjectId);
    res.status(201).json({
      subject,
      added: result.added,
      skipped: result.skipped,
      unavailable: resolved.unavailable,
      truncated: resolved.truncated || result.limited,
      createdSubject: result.createdSubject,
    });
  };

  router.get('/', (req, res) => {
    res.json({ subjects: listSubjects(db, req.userId) });
  });

  router.post('/import', async (req, res) => {
    const { subjectName, url } = parse(importSchema, req.body);
    const resolved = await youtube.resolve(url);
    const userId = req.userId;

    const result = db.transaction(() => {
      let subject = db.prepare('SELECT id FROM subjects WHERE user_id = ? AND name = ? COLLATE NOCASE').get(userId, subjectName);
      let createdSubject = false;
      if (!subject) {
        const count = db.prepare('SELECT COUNT(*) AS n FROM subjects WHERE user_id = ?').get(userId).n;
        if (count >= MAX_SUBJECTS_PER_USER) throw conflict(`You can have up to ${MAX_SUBJECTS_PER_USER} subjects.`);
        const info = db
          .prepare('INSERT INTO subjects (user_id, name, color, created_at) VALUES (?, ?, ?, ?)')
          .run(userId, subjectName, SUBJECT_COLORS[count % SUBJECT_COLORS.length], req.now.toISOString());
        subject = { id: Number(info.lastInsertRowid) };
        createdSubject = true;
      }

      const { added, skipped, limited } = insertVideos(userId, subject.id, resolved, req.now);
      return { subjectId: subject.id, createdSubject, added, skipped, limited };
    })();

    respond(res, userId, resolved, result);
  });

  // Add a video or playlist to an existing subject (link only).
  router.post('/:id/videos', async (req, res) => {
    const id = idParam(req.params.id);
    owned(req.userId, id); // 404 before any network call
    const { url } = parse(linkSchema, req.body);
    const resolved = await youtube.resolve(url);
    const userId = req.userId;

    const result = db.transaction(() => {
      owned(userId, id); // still there?
      return { subjectId: id, createdSubject: false, ...insertVideos(userId, id, resolved, req.now) };
    })();
    respond(res, userId, resolved, result);
  });

  router.get('/:id', (req, res) => {
    const id = idParam(req.params.id);
    owned(req.userId, id);
    const subject = listSubjects(db, req.userId).find((s) => s.id === id);
    const videos = db.prepare('SELECT * FROM videos WHERE subject_id = ? ORDER BY position').all(id).map(videoDto);
    res.json({ subject, videos });
  });

  router.patch('/:id', (req, res) => {
    const id = idParam(req.params.id);
    owned(req.userId, id);
    const { name } = parse(renameSchema, req.body);
    const clash = db.prepare('SELECT id FROM subjects WHERE user_id = ? AND name = ? COLLATE NOCASE AND id <> ?').get(req.userId, name, id);
    if (clash) throw conflict('You already have a subject with that name.');
    db.prepare('UPDATE subjects SET name = ? WHERE id = ?').run(name, id);
    res.json({ subject: listSubjects(db, req.userId).find((s) => s.id === id) });
  });

  router.delete('/:id', (req, res) => {
    const id = idParam(req.params.id);
    owned(req.userId, id);
    db.prepare('DELETE FROM subjects WHERE id = ?').run(id);
    res.status(204).end();
  });

  return router;
}

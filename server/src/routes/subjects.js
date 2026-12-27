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

  const owned = async (userId, id, conn = db) => {
    const subject = await conn.get('SELECT id, name, color FROM subjects WHERE id = ? AND user_id = ?', id, userId);
    if (!subject) throw notFound('Subject not found.');
    return subject;
  };

  /** Inserts the resolved videos at the end of a subject. Call inside a transaction. */
  const insertVideos = async (tx, userId, subjectId, resolved, now) => {
    const stats = await tx.get('SELECT COUNT(*) AS n, COALESCE(MAX(position), 0) AS maxPos FROM videos WHERE subject_id = ?', subjectId);
    let position = stats.maxPos;
    let total = stats.n;
    let added = 0;
    let skipped = 0;
    let limited = false;
    const insertSql = `INSERT OR IGNORE INTO videos (subject_id, user_id, youtube_id, title, channel, thumbnail_url, duration_sec, position, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    for (const v of resolved.videos) {
      if (total >= MAX_VIDEOS_PER_SUBJECT) {
        limited = true;
        break;
      }
      position += 1;
      const info = await tx.run(insertSql, subjectId, userId, v.youtubeId, v.title.slice(0, 300), v.channel.slice(0, 120), v.thumbnailUrl, v.durationSec, position, now.toISOString());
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

  const respond = async (res, userId, resolved, result) => {
    const subject = (await listSubjects(db, userId)).find((s) => s.id === result.subjectId);
    res.status(201).json({
      subject,
      added: result.added,
      skipped: result.skipped,
      unavailable: resolved.unavailable,
      truncated: resolved.truncated || result.limited,
      createdSubject: result.createdSubject,
    });
  };

  router.get('/', async (req, res) => {
    res.json({ subjects: await listSubjects(db, req.userId) });
  });

  router.post('/import', async (req, res) => {
    const { subjectName, url } = parse(importSchema, req.body);
    const resolved = await youtube.resolve(url);
    const userId = req.userId;

    const result = await db.transaction(async (tx) => {
      let subject = await tx.get('SELECT id FROM subjects WHERE user_id = ? AND name = ? COLLATE NOCASE', userId, subjectName);
      let createdSubject = false;
      if (!subject) {
        const count = (await tx.get('SELECT COUNT(*) AS n FROM subjects WHERE user_id = ?', userId)).n;
        if (count >= MAX_SUBJECTS_PER_USER) throw conflict(`You can have up to ${MAX_SUBJECTS_PER_USER} subjects.`);
        const info = await tx.run('INSERT INTO subjects (user_id, name, color, created_at) VALUES (?, ?, ?, ?)', userId, subjectName, SUBJECT_COLORS[count % SUBJECT_COLORS.length], req.now.toISOString());
        subject = { id: Number(info.lastInsertRowid) };
        createdSubject = true;
      }

      const { added, skipped, limited } = await insertVideos(tx, userId, subject.id, resolved, req.now);
      return { subjectId: subject.id, createdSubject, added, skipped, limited };
    });

    await respond(res, userId, resolved, result);
  });

  // Add a video or playlist to an existing subject (link only).
  router.post('/:id/videos', async (req, res) => {
    const id = idParam(req.params.id);
    await owned(req.userId, id); // 404 before any network call
    const { url } = parse(linkSchema, req.body);
    const resolved = await youtube.resolve(url);
    const userId = req.userId;

    const result = await db.transaction(async (tx) => {
      await owned(userId, id, tx); // still there?
      return { subjectId: id, createdSubject: false, ...(await insertVideos(tx, userId, id, resolved, req.now)) };
    });
    await respond(res, userId, resolved, result);
  });

  router.get('/:id', async (req, res) => {
    const id = idParam(req.params.id);
    await owned(req.userId, id);
    const subject = (await listSubjects(db, req.userId)).find((s) => s.id === id);
    const videos = (await db.all('SELECT * FROM videos WHERE subject_id = ? ORDER BY position', id)).map(videoDto);
    res.json({ subject, videos });
  });

  router.patch('/:id', async (req, res) => {
    const id = idParam(req.params.id);
    await owned(req.userId, id);
    const { name } = parse(renameSchema, req.body);
    const clash = await db.get('SELECT id FROM subjects WHERE user_id = ? AND name = ? COLLATE NOCASE AND id <> ?', req.userId, name, id);
    if (clash) throw conflict('You already have a subject with that name.');
    await db.run('UPDATE subjects SET name = ? WHERE id = ?', name, id);
    res.json({ subject: (await listSubjects(db, req.userId)).find((s) => s.id === id) });
  });

  router.delete('/:id', async (req, res) => {
    const id = idParam(req.params.id);
    await owned(req.userId, id);
    // Spelled out (instead of relying on ON DELETE CASCADE) so it behaves the same on every database host.
    await db.transaction(async (tx) => {
      await tx.run('UPDATE pomodoro_sessions SET subject_id = NULL WHERE subject_id = ?', id);
      await tx.run('DELETE FROM videos WHERE subject_id = ?', id);
      await tx.run('DELETE FROM subjects WHERE id = ?', id);
    });
    res.status(204).end();
  });

  return router;
}

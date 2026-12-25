import { XP_PER_VIDEO } from '../constants.js';

export const videoDto = (v) => ({
  id: v.id,
  subjectId: v.subject_id,
  youtubeId: v.youtube_id,
  title: v.title,
  channel: v.channel,
  thumbnailUrl: v.thumbnail_url,
  durationSec: v.duration_sec,
  watchedSec: v.completed_at ? Math.max(v.watched_sec, v.duration_sec) : v.watched_sec,
  completed: Boolean(v.completed_at),
  position: v.position,
});

/** All subjects of a user with progress numbers, tiles (one per video) and the next video to watch. */
export function listSubjects(db, userId) {
  const subjects = db
    .prepare('SELECT id, name, color, created_at FROM subjects WHERE user_id = ? ORDER BY created_at DESC, id DESC')
    .all(userId);
  const videos = db
    .prepare(
      `SELECT id, subject_id, title, thumbnail_url, duration_sec, watched_sec, completed_at
       FROM videos WHERE user_id = ? ORDER BY subject_id, position`,
    )
    .all(userId);

  const bySubject = new Map(subjects.map((s) => [s.id, []]));
  for (const v of videos) bySubject.get(v.subject_id)?.push(v);

  return subjects.map((s) => {
    const list = bySubject.get(s.id);
    const completed = list.filter((v) => v.completed_at).length;
    const next = list.find((v) => !v.completed_at) ?? null;
    return {
      id: s.id,
      name: s.name,
      color: s.color,
      total: list.length,
      completed,
      pending: list.length - completed,
      pct: list.length ? Math.round((completed / list.length) * 100) : 0,
      xpRemaining: (list.length - completed) * XP_PER_VIDEO,
      tiles: list.map((v) => (v.completed_at ? 1 : 0)),
      next: next ? { id: next.id, title: next.title, thumbnailUrl: next.thumbnail_url } : null,
    };
  });
}

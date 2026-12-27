import { STUDY_THRESHOLD_SEC } from '../constants.js';
import { addDays, diffDays } from '../time.js';

/** Days (ascending) on which the user studied. */
async function studyDays(db, userId) {
  const rows = await db.all('SELECT day FROM daily_stats WHERE user_id = ? AND (videos_completed > 0 OR focus_sec > 0 OR watch_sec >= ?) ORDER BY day ASC', userId, STUDY_THRESHOLD_SEC);
  return rows.map((r) => r.day);
}

/**
 * current: consecutive study days ending today, or yesterday if the user has not studied yet today
 *          (the streak is still alive until the day is over).
 * longest: best run ever.
 */
export async function getStreak(db, userId, today) {
  const days = await studyDays(db, userId);
  const set = new Set(days);
  const studiedToday = set.has(today);

  let current = 0;
  let cursor = studiedToday ? today : addDays(today, -1);
  while (set.has(cursor)) {
    current += 1;
    cursor = addDays(cursor, -1);
  }

  let longest = 0;
  let run = 0;
  for (let i = 0; i < days.length; i += 1) {
    run = i > 0 && diffDays(days[i], days[i - 1]) === 1 ? run + 1 : 1;
    if (run > longest) longest = run;
  }

  const last7 = Array.from({ length: 7 }, (_, i) => set.has(addDays(today, i - 6)));
  return { current, longest, studiedToday, last7 };
}

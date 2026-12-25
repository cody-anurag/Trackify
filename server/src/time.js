/** Calendar-day helpers. Days are "YYYY-MM-DD" strings in the user's own time zone. */

export function resolveTimezone(tz) {
  if (typeof tz !== 'string' || tz.length === 0 || tz.length > 64) return null;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz });
    return tz;
  } catch {
    return null;
  }
}

export function dayInTz(date, tz) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

const toUtc = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

export function addDays(day, n) {
  return new Date(toUtc(day) + n * 86_400_000).toISOString().slice(0, 10);
}

export function diffDays(a, b) {
  return Math.round((toUtc(a) - toUtc(b)) / 86_400_000);
}

/** 0 = Monday ... 6 = Sunday */
export function weekdayIndex(day) {
  return (new Date(toUtc(day)).getUTCDay() + 6) % 7;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const weekdayLabel = (day) => WEEKDAYS[weekdayIndex(day)];
export const monthDayLabel = (day) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`;

/** Game rules. Change them here and the whole app follows. */
export const XP_PER_VIDEO = 20;
export const XP_PER_GOAL = 10;
export const XP_PER_POMODORO = 5;
export const XP_PER_LEVEL = 100;

/** Study blocks (pomodoro). Minutes. */
export const POMODORO_MIN_MIN = 10;
export const POMODORO_MAX_MIN = 180;
/** A block can be completed this many seconds before its end (network and clock jitter). */
export const POMODORO_GRACE_SEC = 3;

/** A day counts towards the streak after this many seconds of watching (or when a video is completed). */
export const STUDY_THRESHOLD_SEC = 60;

export const MAX_GOALS_PER_DAY = 10;
export const MAX_SUBJECTS_PER_USER = 50;
export const MAX_VIDEOS_PER_SUBJECT = 500;

export const SUBJECT_COLORS = ['#8B7CFF', '#3DD68C', '#5BC0FF', '#FF8F40', '#FF7AB6', '#F5B544'];

export const LEVEL_TITLES = [
  { from: 1, title: 'Beginner' },
  { from: 3, title: 'Learner' },
  { from: 6, title: 'Scholar' },
  { from: 10, title: 'Expert' },
  { from: 15, title: 'Master' },
];

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const MIGRATIONS = [
  /* 1 */ `
  CREATE TABLE users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT    NOT NULL,
    email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT    NOT NULL,
    timezone      TEXT    NOT NULL DEFAULT 'UTC',
    xp            INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT    NOT NULL
  );

  CREATE TABLE subjects (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name       TEXT    NOT NULL,
    color      TEXT    NOT NULL,
    created_at TEXT    NOT NULL
  );
  CREATE UNIQUE INDEX idx_subjects_user_name ON subjects(user_id, name COLLATE NOCASE);

  CREATE TABLE videos (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    subject_id      INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
    user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    youtube_id      TEXT    NOT NULL,
    title           TEXT    NOT NULL,
    channel         TEXT    NOT NULL DEFAULT '',
    thumbnail_url   TEXT    NOT NULL,
    duration_sec    INTEGER NOT NULL DEFAULT 0,
    position        INTEGER NOT NULL,
    watched_sec     INTEGER NOT NULL DEFAULT 0,
    last_watched_at TEXT,
    completed_at    TEXT,
    created_at      TEXT    NOT NULL,
    UNIQUE (subject_id, youtube_id)
  );
  CREATE INDEX idx_videos_subject ON videos(subject_id, position);
  CREATE INDEX idx_videos_user ON videos(user_id);

  -- One row per XP reward. The unique key makes every reward happen exactly once.
  CREATE TABLE xp_events (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind          TEXT    NOT NULL CHECK (kind IN ('video', 'goal')),
    ref_key       TEXT    NOT NULL,
    title         TEXT    NOT NULL,
    subject_name  TEXT,
    subject_color TEXT,
    xp            INTEGER NOT NULL,
    day           TEXT    NOT NULL,
    created_at    TEXT    NOT NULL,
    UNIQUE (user_id, kind, ref_key)
  );
  CREATE INDEX idx_xp_events_user ON xp_events(user_id, created_at);

  CREATE TABLE daily_stats (
    user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day              TEXT    NOT NULL,
    videos_completed INTEGER NOT NULL DEFAULT 0,
    watch_sec        INTEGER NOT NULL DEFAULT 0,
    xp               INTEGER NOT NULL DEFAULT 0,
    goals_completed  INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, day)
  );

  CREATE TABLE goals (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day          TEXT    NOT NULL,
    title        TEXT    NOT NULL,
    completed_at TEXT,
    created_at   TEXT    NOT NULL
  );
  CREATE INDEX idx_goals_user_day ON goals(user_id, day);
  `,
  /* 2 */ `
  -- xp_events.kind gains 'pomodoro'. SQLite cannot alter a CHECK, so the table is rebuilt.
  CREATE TABLE xp_events_new (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind          TEXT    NOT NULL CHECK (kind IN ('video', 'goal', 'pomodoro')),
    ref_key       TEXT    NOT NULL,
    title         TEXT    NOT NULL,
    subject_name  TEXT,
    subject_color TEXT,
    xp            INTEGER NOT NULL,
    day           TEXT    NOT NULL,
    created_at    TEXT    NOT NULL,
    UNIQUE (user_id, kind, ref_key)
  );
  INSERT INTO xp_events_new (id, user_id, kind, ref_key, title, subject_name, subject_color, xp, day, created_at)
    SELECT id, user_id, kind, ref_key, title, subject_name, subject_color, xp, day, created_at FROM xp_events;
  DROP TABLE xp_events;
  ALTER TABLE xp_events_new RENAME TO xp_events;
  CREATE INDEX idx_xp_events_user ON xp_events(user_id, created_at);

  ALTER TABLE daily_stats ADD COLUMN focus_sec INTEGER NOT NULL DEFAULT 0;

  CREATE TABLE pomodoro_sessions (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    subject_id   INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
    label        TEXT    NOT NULL,
    duration_min INTEGER NOT NULL,
    status       TEXT    NOT NULL CHECK (status IN ('running', 'completed', 'cancelled')),
    started_at   TEXT    NOT NULL,
    ends_at      TEXT    NOT NULL,
    completed_at TEXT
  );
  CREATE INDEX idx_pomodoro_user ON pomodoro_sessions(user_id, started_at);
  -- At most one running block per user.
  CREATE UNIQUE INDEX idx_pomodoro_one_running ON pomodoro_sessions(user_id) WHERE status = 'running';
  `,
];

/**
 * Thin wrapper over Node's built-in SQLite (node:sqlite) that exposes the small
 * API the app uses: prepare().run/get/all, exec, pragma, transaction, close.
 * Rows are returned as plain objects. No native compilation is needed.
 */
class Db {
  constructor(file) {
    this.raw = new DatabaseSync(file);
    this.depth = 0;
  }

  prepare(sql) {
    const stmt = this.raw.prepare(sql);
    return {
      run: (...args) => stmt.run(...args),
      get: (...args) => {
        const row = stmt.get(...args);
        return row ? { ...row } : undefined;
      },
      all: (...args) => stmt.all(...args).map((r) => ({ ...r })),
    };
  }

  exec(sql) {
    this.raw.exec(sql);
  }

  pragma(text, { simple = false } = {}) {
    if (text.includes('=')) {
      this.raw.exec(`PRAGMA ${text}`);
      return undefined;
    }
    const rows = this.raw.prepare(`PRAGMA ${text}`).all().map((r) => ({ ...r }));
    return simple ? Object.values(rows[0] ?? {})[0] : rows;
  }

  /** Returns a function that runs fn inside a transaction (nested calls use savepoints). */
  transaction(fn) {
    return (...args) => {
      const outer = this.depth === 0;
      const name = `sp_${this.depth}`;
      this.raw.exec(outer ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${name}`);
      this.depth += 1;
      try {
        const result = fn(...args);
        this.depth -= 1;
        this.raw.exec(outer ? 'COMMIT' : `RELEASE ${name}`);
        return result;
      } catch (err) {
        this.depth -= 1;
        this.raw.exec(outer ? 'ROLLBACK' : `ROLLBACK TO ${name}; RELEASE ${name}`);
        throw err;
      }
    };
  }

  close() {
    this.raw.close();
  }
}

/** Opens (and migrates) the SQLite database. Use ':memory:' for tests. */
export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Db(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  migrate(db);
  return db;
}

function migrate(db) {
  const current = db.pragma('user_version', { simple: true });
  for (let v = current; v < MIGRATIONS.length; v += 1) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
}

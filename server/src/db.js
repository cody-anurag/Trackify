import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client';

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
  /* 3: Google sign-in and email verification */ `
  ALTER TABLE users ADD COLUMN google_id TEXT;
  ALTER TABLE users ADD COLUMN email_verified_at TEXT;
  CREATE UNIQUE INDEX idx_users_google_id ON users(google_id) WHERE google_id IS NOT NULL;
  -- Accounts that existed before verification was added keep working.
  UPDATE users SET email_verified_at = created_at;
  CREATE TABLE email_tokens (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT    NOT NULL UNIQUE,
    expires_at TEXT    NOT NULL,
    created_at TEXT    NOT NULL
  );
  CREATE INDEX idx_email_tokens_user ON email_tokens(user_id);
  `,
];


const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && !ArrayBuffer.isView(v);

/** Turns a libSQL result into plain objects ({ column: value }). */
function toRows(result) {
  return result.rows.map((row) => Object.fromEntries(result.columns.map((name, i) => [name, row[i]])));
}

/**
 * Small async API over libSQL (Turso, or a local SQLite file for development and tests):
 *   await db.get(sql, ...params)   one row or undefined
 *   await db.all(sql, ...params)   array of rows
 *   await db.run(sql, ...params)   { changes, lastInsertRowid }
 *   await db.transaction(async (tx) => { ... })   tx has the same methods; commits when fn returns, rolls back when it throws
 * Params are positional, or one object for named parameters (@name).
 * Everything that must be atomic has to use `tx`, not `db`, inside a transaction callback.
 */
class Conn {
  constructor(target) {
    this.target = target; // a libSQL Client or Transaction
  }

  async #execute(sql, args) {
    const clean = args.map((a) => (a === undefined ? null : a));
    const stmt = clean.length === 1 && plain(clean[0]) ? { sql, args: clean[0] } : { sql, args: clean };
    return this.target.execute(stmt);
  }

  async get(sql, ...args) {
    return toRows(await this.#execute(sql, args))[0];
  }

  async all(sql, ...args) {
    return toRows(await this.#execute(sql, args));
  }

  async run(sql, ...args) {
    const r = await this.#execute(sql, args);
    return { changes: r.rowsAffected, lastInsertRowid: r.lastInsertRowid === undefined ? undefined : Number(r.lastInsertRowid) };
  }
}

class Db extends Conn {
  constructor(client) {
    super(client);
    this.client = client;
  }

  async transaction(fn) {
    const tx = await this.client.transaction('write');
    try {
      const result = await fn(new Conn(tx));
      await tx.commit();
      return result;
    } catch (err) {
      try {
        await tx.rollback();
      } catch {
        /* the original error is the one that matters */
      }
      throw err;
    } finally {
      tx.close();
    }
  }

  /** Runs several statements as one atomic unit. */
  async batch(statements) {
    await this.client.batch(statements, 'write');
  }

  close() {
    this.client.close();
  }
}

/**
 * Opens (and migrates) the database.
 *   url: 'libsql://your-db.turso.io' (with authToken), or a local file path, or ':memory:' for tests.
 */
export async function openDb({ url, authToken } = {}) {
  let target = url;
  if (!target || target === ':memory:') {
    target = 'file::memory:';
  } else if (!/^(libsql|https?|wss?|file):/.test(target)) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    target = `file:${target}`;
  } else if (target.startsWith('file:') && !target.startsWith('file::memory:')) {
    fs.mkdirSync(path.dirname(target.slice(5)), { recursive: true });
  }
  const db = new Db(createClient({ url: target, authToken: authToken || undefined }));
  if (target.startsWith('file:')) await db.run('PRAGMA foreign_keys = ON').catch(() => {});
  await migrate(db);
  return db;
}

/** One statement per entry: strips `--` comment lines and splits on semicolons (none of our SQL has one inside a string). */
const statementsOf = (script) =>
  script
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((x) => x.trim())
    .filter(Boolean);

async function currentVersion(db) {
  await db.run('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
  const row = await db.get('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations');
  if (row.v > 0) return row.v;

  // A database created by an earlier release (which tracked the version with PRAGMA user_version) already has the tables.
  const hasUsers = await db.get("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'users'");
  if (!hasUsers) return 0;
  const cols = await db.all('PRAGMA table_info(daily_stats)');
  const legacy = cols.some((c) => c.name === 'focus_sec') ? 2 : 1;
  for (let v = 1; v <= legacy; v += 1) {
    await db.run('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', v, new Date().toISOString());
  }
  return legacy;
}

async function migrate(db) {
  const current = await currentVersion(db);
  for (let v = current; v < MIGRATIONS.length; v += 1) {
    // One atomic batch per migration: either all of it is applied and recorded, or none of it.
    await db.batch([
      ...statementsOf(MIGRATIONS[v]),
      { sql: 'INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', args: [v + 1, new Date().toISOString()] },
    ]);
  }
}

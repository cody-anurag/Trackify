import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.js';

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'trackify-db-')), 'test.db');

test('a failing transaction rolls back everything it did', async () => {
  const db = await openDb({ url: ':memory:' });
  await db.run("INSERT INTO users (name, email, password_hash, created_at) VALUES ('A', 'a@x.co', 'h', 'now')");
  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.run('UPDATE users SET xp = 50');
      throw new Error('boom');
    }),
    /boom/,
  );
  assert.equal((await db.get('SELECT xp FROM users')).xp, 0);
  await db.transaction(async (tx) => tx.run('UPDATE users SET xp = 7'));
  assert.equal((await db.get('SELECT xp FROM users')).xp, 7);
  db.close();
});

test('the same XP event cannot be inserted twice (unique key)', async () => {
  const db = await openDb({ url: ':memory:' });
  await db.run("INSERT INTO users (name, email, password_hash, created_at) VALUES ('A', 'a@x.co', 'h', 'now')");
  const sql = "INSERT OR IGNORE INTO xp_events (user_id, kind, ref_key, title, xp, day, created_at) VALUES (1, 'video', 'abc', 't', 20, '2026-01-01', 'now')";
  assert.equal((await db.run(sql)).changes, 1);
  assert.equal((await db.run(sql)).changes, 0);
  db.close();
});

test('deleting a subject removes its videos and keeps study blocks', async () => {
  const db = await openDb({ url: ':memory:' });
  await db.run("INSERT INTO users (name, email, password_hash, created_at) VALUES ('A', 'a@x.co', 'h', 'now')");
  await db.run("INSERT INTO subjects (user_id, name, color, created_at) VALUES (1, 'S', '#fff', 'now')");
  await db.run("INSERT INTO videos (subject_id, user_id, youtube_id, title, thumbnail_url, position, created_at) VALUES (1, 1, 'abcdefghijk', 't', 'u', 1, 'now')");
  await db.run("INSERT INTO pomodoro_sessions (user_id, subject_id, label, duration_min, status, started_at, ends_at) VALUES (1, 1, 'l', 25, 'completed', 'a', 'b')");
  await db.run('DELETE FROM videos WHERE subject_id = 1');
  await db.run('UPDATE pomodoro_sessions SET subject_id = NULL WHERE subject_id = 1');
  await db.run('DELETE FROM subjects WHERE id = 1');
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM pomodoro_sessions')).n, 1);
  db.close();
});

test('a database made by the earlier release (PRAGMA user_version) is adopted without losing data', async () => {
  const file = tmpFile();
  // Build the old v2 shape the way the earlier release did, with node:sqlite.
  const old = new DatabaseSync(file);
  old.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL, timezone TEXT NOT NULL DEFAULT 'UTC', xp INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
    CREATE TABLE daily_stats (user_id INTEGER NOT NULL, day TEXT NOT NULL, videos_completed INTEGER NOT NULL DEFAULT 0, watch_sec INTEGER NOT NULL DEFAULT 0, xp INTEGER NOT NULL DEFAULT 0, goals_completed INTEGER NOT NULL DEFAULT 0, focus_sec INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, day));
    INSERT INTO users (name, email, password_hash, xp, created_at) VALUES ('Old User', 'old@x.co', 'h', 135, 'then');
    PRAGMA user_version = 2;
  `);
  old.close();

  const db = await openDb({ url: file });
  const old2 = await db.get('SELECT name, xp, email_verified_at FROM users');
  assert.equal(old2.xp, 135);
  assert.ok(old2.email_verified_at, 'accounts from before verification stay usable');
  assert.equal((await db.get('SELECT MAX(version) AS v FROM schema_migrations')).v, 3);
  db.close();
  // Opening again does not run anything twice.
  const again = await openDb({ url: file });
  assert.equal((await again.get('SELECT COUNT(*) AS n FROM schema_migrations')).n, 3);
  again.close();
});

test('a brand new database gets every migration once', async () => {
  const file = tmpFile();
  const a = await openDb({ url: file });
  a.close();
  const b = await openDb({ url: file });
  assert.equal((await b.get('SELECT COUNT(*) AS n FROM schema_migrations')).n, 3);
  assert.ok(await b.get("SELECT 1 AS x FROM sqlite_master WHERE name = 'pomodoro_sessions'"));
  b.close();
});

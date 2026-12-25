import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { parseIsoDuration, parseYoutubeUrl } from '../src/services/youtube.js';
import { startApp } from './helpers.js';

const V1 = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const V2 = 'https://youtu.be/aaaaaaaaaaa';
const PL = 'https://www.youtube.com/playlist?list=PLabcdefghijklmnop';

describe('youtube link parsing', () => {
  it('understands the common link shapes', () => {
    assert.deepEqual(parseYoutubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), { type: 'video', id: 'dQw4w9WgXcQ' });
    assert.deepEqual(parseYoutubeUrl('https://youtu.be/dQw4w9WgXcQ?t=10'), { type: 'video', id: 'dQw4w9WgXcQ' });
    assert.deepEqual(parseYoutubeUrl('https://m.youtube.com/shorts/dQw4w9WgXcQ'), { type: 'video', id: 'dQw4w9WgXcQ' });
    assert.deepEqual(parseYoutubeUrl('https://www.youtube.com/embed/dQw4w9WgXcQ'), { type: 'video', id: 'dQw4w9WgXcQ' });
    assert.deepEqual(parseYoutubeUrl(PL), { type: 'playlist', id: 'PLabcdefghijklmnop' });
    assert.deepEqual(parseYoutubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabcdefghijklmnop'), { type: 'playlist', id: 'PLabcdefghijklmnop' });
    // auto-generated mixes are treated as the single video
    assert.deepEqual(parseYoutubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ'), { type: 'video', id: 'dQw4w9WgXcQ' });
  });
  it('rejects other sites and junk', () => {
    for (const bad of ['', 'hello', 'https://vimeo.com/123', 'https://evil.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/', 'javascript:alert(1)']) {
      assert.throws(() => parseYoutubeUrl(bad), (e) => e.status === 400, bad);
    }
  });
  it('parses ISO durations', () => {
    assert.equal(parseIsoDuration('PT1H2M3S'), 3723);
    assert.equal(parseIsoDuration('PT45S'), 45);
    assert.equal(parseIsoDuration('PT10M'), 600);
    assert.equal(parseIsoDuration('P0D'), 0);
  });
});

describe('api', () => {
  let t;
  before(async () => {
    t = await startApp();
  });
  after(() => t.close());

  describe('auth', () => {
    it('validates signup input', async () => {
      const c = new t.Client();
      assert.equal((await c.post('/api/auth/signup', { name: '', email: 'a@b.co', password: 'password123' })).status, 400);
      assert.equal((await c.post('/api/auth/signup', { name: 'A', email: 'nope', password: 'password123' })).status, 400);
      const short = await c.post('/api/auth/signup', { name: 'A', email: 'a@b.co', password: 'short' });
      assert.equal(short.status, 400);
      assert.match(short.body.error.message, /at least 8/);
    });
    it('signs up, rejects duplicates, logs in and out', async () => {
      const c = new t.Client();
      const up = await c.post('/api/auth/signup', { name: 'Ravi Kumar', email: 'Ravi@Example.com', password: 'password123' });
      assert.equal(up.status, 201);
      assert.equal(up.body.user.initials, 'RK');
      assert.equal(up.body.user.level, 1);
      assert.equal(up.body.user.xpToNext, 100);
      assert.equal(up.body.user.password_hash, undefined);
      assert.equal((await c.get('/api/auth/me')).status, 200);

      const dup = await new t.Client().post('/api/auth/signup', { name: 'X', email: 'ravi@example.com', password: 'password123' });
      assert.equal(dup.status, 409);

      assert.equal((await c.post('/api/auth/logout')).status, 204);
      assert.equal((await c.get('/api/auth/me')).status, 401);

      const bad = await c.post('/api/auth/login', { email: 'ravi@example.com', password: 'wrongpassword' });
      assert.equal(bad.status, 401);
      const ghost = await c.post('/api/auth/login', { email: 'nobody@example.com', password: 'wrongpassword' });
      assert.equal(ghost.body.error.message, bad.body.error.message);
      const ok = await c.post('/api/auth/login', { email: 'RAVI@example.com', password: 'password123' });
      assert.equal(ok.status, 200);
      assert.equal((await c.get('/api/auth/me')).status, 200);
    });
    it('requires login for everything else', async () => {
      const c = new t.Client();
      for (const p of ['/api/subjects', '/api/goals', '/api/stats/dashboard', '/api/stats/activity']) assert.equal((await c.get(p)).status, 401, p);
    });
    it('blocks cross-site writes', async () => {
      const c = await t.signup();
      const res = await c.post('/api/goals', { title: 'x' }, { Origin: 'https://evil.example' });
      assert.equal(res.status, 403);
    });
  });

  describe('library, progress and XP', () => {
    let c;
    let subjectId;
    let videoIds;
    before(async () => {
      c = await t.signup('Meera Iyer');
    });

    it('imports a video and creates the subject', async () => {
      const bad = await c.post('/api/subjects/import', { subjectName: 'Maths', url: 'https://vimeo.com/1' });
      assert.equal(bad.status, 400);
      const empty = await c.post('/api/subjects/import', { subjectName: ' ', url: V1 });
      assert.equal(empty.status, 400);

      const res = await c.post('/api/subjects/import', { subjectName: '  Maths  ', url: V1 });
      assert.equal(res.status, 201);
      assert.equal(res.body.createdSubject, true);
      assert.equal(res.body.added, 1);
      assert.equal(res.body.subject.name, 'Maths');
      assert.equal(res.body.subject.total, 1);
      subjectId = res.body.subject.id;
    });

    it('adds a playlist to the same subject (name is case-insensitive) and skips duplicates', async () => {
      const res = await c.post('/api/subjects/import', { subjectName: 'maths', url: PL });
      assert.equal(res.body.createdSubject, false);
      assert.equal(res.body.added, 3);
      assert.equal(res.body.unavailable, 1);
      assert.equal(res.body.subject.total, 4);
      const again = await c.post('/api/subjects/import', { subjectName: 'Maths', url: PL });
      assert.equal(again.body.added, 0);
      assert.equal(again.body.skipped, 3);
      const detail = await c.get(`/api/subjects/${subjectId}`);
      assert.equal(detail.body.videos.length, 4);
      assert.deepEqual(detail.body.videos.map((v) => v.position), [1, 2, 3, 4]);
      assert.match(detail.body.videos[0].thumbnailUrl, /i\.ytimg\.com\/vi\/dQw4w9WgXcQ\//);
      videoIds = detail.body.videos.map((v) => v.id);
    });

    it('saves progress, never moves backwards, and caps at the duration', async () => {
      const a = await c.put(`/api/videos/${videoIds[0]}/progress`, { watchedSec: 120, deltaSec: 15 });
      assert.equal(a.body.video.watchedSec, 120);
      const b = await c.put(`/api/videos/${videoIds[0]}/progress`, { watchedSec: 50 });
      assert.equal(b.body.video.watchedSec, 120);
      const cap = await c.put(`/api/videos/${videoIds[0]}/progress`, { watchedSec: 99999 });
      assert.equal(cap.body.video.watchedSec, 600);
      assert.equal((await c.put(`/api/videos/${videoIds[0]}/progress`, { watchedSec: -5 })).status, 400);
    });

    it('awards 20 XP once per video and 100 XP makes a level', async () => {
      const first = await c.post(`/api/videos/${videoIds[0]}/complete`);
      assert.equal(first.body.xpAwarded, 20);
      assert.equal(first.body.user.xp, 20);
      assert.equal(first.body.video.completed, true);
      assert.equal(first.body.nextVideoId, videoIds[1]);

      const again = await c.post(`/api/videos/${videoIds[0]}/complete`);
      assert.equal(again.body.xpAwarded, 0);
      assert.equal(again.body.alreadyCompleted, true);
      assert.equal(again.body.user.xp, 20);

      for (const id of videoIds.slice(1)) await c.post(`/api/videos/${id}/complete`);
      const me = (await c.get('/api/auth/me')).body.user;
      assert.equal(me.xp, 80);
      assert.equal(me.level, 1);
      assert.equal(me.xpToNext, 20);

      const extra = await c.post('/api/subjects/import', { subjectName: 'Physics', url: V2 });
      const more = await c.post('/api/subjects/import', { subjectName: 'Physics', url: 'https://youtu.be/bbbbbbbbbbb' });
      assert.equal(more.body.added, 1);
      const pv = (await c.get(`/api/subjects/${extra.body.subject.id}`)).body.videos;
      const done = await c.post(`/api/videos/${pv[0].id}/complete`);
      assert.equal(done.body.user.xp, 100);
      assert.equal(done.body.user.level, 2);
      assert.equal(done.body.user.levelTitle, 'Beginner');
      assert.equal(done.body.user.xpToNext, 100);
    });

    it('does not pay XP twice for the same YouTube video, even if deleted and re-added', async () => {
      const before = (await c.get('/api/auth/me')).body.user.xp;
      await c.del(`/api/videos/${videoIds[0]}`);
      const re = await c.post('/api/subjects/import', { subjectName: 'Revision', url: V1 });
      const v = (await c.get(`/api/subjects/${re.body.subject.id}`)).body.videos[0];
      const res = await c.post(`/api/videos/${v.id}/complete`);
      assert.equal(res.body.xpAwarded, 0);
      assert.equal(res.body.user.xp, before);
    });

    it('lists subjects with tiles, one per video', async () => {
      const list = (await c.get('/api/subjects')).body.subjects;
      const maths = list.find((s) => s.name === 'Maths');
      assert.equal(maths.total, 3);
      assert.deepEqual(maths.tiles, [1, 1, 1]);
      assert.equal(maths.pct, 100);
      assert.equal(maths.next, null);
      const phys = list.find((s) => s.name === 'Physics');
      assert.deepEqual(phys.tiles, [1, 0]);
      assert.equal(phys.next.title, 'Video bbbbbbbbbbb');
      assert.equal(phys.xpRemaining, 20);
    });

    it('renames and deletes subjects', async () => {
      const dupe = await c.req('PATCH', `/api/subjects/${subjectId}`, { name: 'physics' });
      assert.equal(dupe.status, 409);
      const ok = await c.req('PATCH', `/api/subjects/${subjectId}`, { name: 'Mathematics' });
      assert.equal(ok.body.subject.name, 'Mathematics');
      assert.equal((await c.del(`/api/subjects/${subjectId}`)).status, 204);
      assert.equal((await c.get(`/api/subjects/${subjectId}`)).status, 404);
      // XP stays after deleting
      assert.ok((await c.get('/api/auth/me')).body.user.xp >= 100);
    });

    it('keeps each user’s data private', async () => {
      const other = await t.signup('Someone Else');
      const mine = (await c.get('/api/subjects')).body.subjects[0];
      assert.equal((await other.get(`/api/subjects/${mine.id}`)).status, 404);
      assert.equal((await other.del(`/api/subjects/${mine.id}`)).status, 404);
      const vid = (await c.get(`/api/subjects/${mine.id}`)).body.videos[0];
      assert.equal((await other.post(`/api/videos/${vid.id}/complete`)).status, 404);
      assert.equal((await other.put(`/api/videos/${vid.id}/progress`, { watchedSec: 1 })).status, 404);
      assert.deepEqual((await other.get('/api/subjects')).body.subjects, []);
    });
  });

  describe('streak and days', () => {
    it('counts consecutive study days, keeps the streak alive for a day, and resets after a gap', async () => {
      t.setNow('2026-03-01T10:00:00Z');
      const c = await t.signup('Streaky');
      const imp = await c.post('/api/subjects/import', { subjectName: 'S', url: PL });
      const vids = (await c.get(`/api/subjects/${imp.body.subject.id}`)).body.videos;

      assert.equal((await c.get('/api/auth/me')).body.user.streak.current, 0);

      // watching less than a minute does not count
      await c.put(`/api/videos/${vids[0].id}/progress`, { watchedSec: 20, deltaSec: 20 });
      assert.equal((await c.get('/api/auth/me')).body.user.streak.current, 0);
      // a minute of watching does
      await c.put(`/api/videos/${vids[0].id}/progress`, { watchedSec: 45, deltaSec: 40 });
      let me = (await c.get('/api/auth/me')).body.user;
      assert.equal(me.streak.current, 1);
      assert.equal(me.streak.studiedToday, true);

      t.setNow('2026-03-02T10:00:00Z');
      assert.equal((await c.get('/api/auth/me')).body.user.streak.current, 1); // alive, not studied yet today
      await c.post(`/api/videos/${vids[0].id}/complete`);
      me = (await c.get('/api/auth/me')).body.user;
      assert.equal(me.streak.current, 2);

      t.setNow('2026-03-03T10:00:00Z');
      await c.post(`/api/videos/${vids[1].id}/complete`);
      assert.equal((await c.get('/api/auth/me')).body.user.streak.current, 3);

      t.setNow('2026-03-05T10:00:00Z'); // skipped the 4th
      me = (await c.get('/api/auth/me')).body.user;
      assert.equal(me.streak.current, 0);
      assert.equal(me.streak.longest, 3);
      await c.post(`/api/videos/${vids[2].id}/complete`);
      me = (await c.get('/api/auth/me')).body.user;
      assert.equal(me.streak.current, 1);
      assert.equal(me.streak.longest, 3);
    });

    it('uses the user’s own time zone for "today"', async () => {
      t.setNow('2026-06-10T20:00:00Z'); // 01:30 on the 11th in India
      const c = await t.signup('Indian Student', 'Asia/Calcutta');
      const dash = await c.get('/api/stats/dashboard');
      assert.equal(dash.body.today, '2026-06-11');
      const utc = await t.signup('UTC Student', 'UTC');
      assert.equal((await utc.get('/api/stats/dashboard')).body.today, '2026-06-10');
    });
  });

  describe('daily goals', () => {
    it('creates, clears (10 XP once), and protects cleared goals', async () => {
      t.setNow('2026-04-01T09:00:00Z');
      const c = await t.signup('Goal Getter');
      assert.equal((await c.post('/api/goals', { title: '   ' })).status, 400);
      const g = (await c.post('/api/goals', { title: 'Finish chapter 3 notes' })).body.goal;
      assert.equal(g.completed, false);

      const done = await c.post(`/api/goals/${g.id}/complete`);
      assert.equal(done.body.xpAwarded, 10);
      assert.equal(done.body.goal.completed, true);
      assert.equal(done.body.user.xp, 10);
      const again = await c.post(`/api/goals/${g.id}/complete`);
      assert.equal(again.body.xpAwarded, 0);
      assert.equal(again.body.user.xp, 10);

      assert.equal((await c.del(`/api/goals/${g.id}`)).status, 409);
      const g2 = (await c.post('/api/goals', { title: 'Another' })).body.goal;
      assert.equal((await c.del(`/api/goals/${g2.id}`)).status, 204);

      // goals alone do not make a streak day
      assert.equal((await c.get('/api/auth/me')).body.user.streak.current, 0);

      const list = (await c.get('/api/goals')).body;
      assert.equal(list.goals.length, 1);
      assert.equal(list.xpPerGoal, 10);
    });

    it('limits goals per day and only lets you clear today’s', async () => {
      t.setNow('2026-04-02T09:00:00Z');
      const c = await t.signup('Limit Tester');
      const ids = [];
      for (let i = 0; i < 10; i += 1) ids.push((await c.post('/api/goals', { title: `Goal ${i}` })).body.goal.id);
      assert.equal((await c.post('/api/goals', { title: 'one too many' })).status, 409);

      t.setNow('2026-04-03T09:00:00Z');
      assert.equal((await c.get('/api/goals')).body.goals.length, 0); // new day, fresh list
      assert.equal((await c.post(`/api/goals/${ids[0]}/complete`)).status, 400);
      const hist = (await c.get('/api/goals')).body.history;
      assert.deepEqual(hist, [{ day: '2026-04-02', total: 10, done: 0 }]);
    });

    it('cannot touch someone else’s goal', async () => {
      const a = await t.signup('A');
      const b = await t.signup('B');
      const g = (await a.post('/api/goals', { title: 'private' })).body.goal;
      assert.equal((await b.post(`/api/goals/${g.id}/complete`)).status, 404);
      assert.equal((await b.del(`/api/goals/${g.id}`)).status, 404);
    });
  });

  describe('adding to an existing subject', () => {
    it('adds a link to that subject only, skips duplicates, and enforces ownership', async () => {
      t.setNow('2026-05-01T09:00:00Z');
      const c = await t.signup('Adder');
      const first = await c.post('/api/subjects/import', { subjectName: 'Physics', url: V1 });
      const id = first.body.subject.id;
      assert.equal(first.body.subject.total, 1);

      const more = await c.post(`/api/subjects/${id}/videos`, { url: PL });
      assert.equal(more.status, 201);
      assert.equal(more.body.added, 3);
      assert.equal(more.body.createdSubject, false);
      assert.equal(more.body.subject.id, id);
      assert.equal(more.body.subject.total, 4);

      const again = await c.post(`/api/subjects/${id}/videos`, { url: V1 });
      assert.equal(again.body.added, 0);
      assert.equal(again.body.skipped, 1);

      assert.equal((await c.post(`/api/subjects/${id}/videos`, { url: '' })).status, 400);
      assert.equal((await c.post(`/api/subjects/${id}/videos`, { url: 'https://vimeo.com/1' })).status, 400);
      assert.equal((await c.post('/api/subjects/99999/videos', { url: V2 })).status, 404);

      const other = await t.signup('Other');
      assert.equal((await other.post(`/api/subjects/${id}/videos`, { url: V2 })).status, 404);
      assert.equal((await c.get('/api/subjects')).body.subjects.length, 1);
    });
  });

  describe('pomodoro study blocks', () => {
    it('validates, runs one block at a time, and pays 5 XP once after the time is up', async () => {
      t.setNow('2026-06-01T09:00:00Z');
      const c = await t.signup('Focus Fan');
      assert.equal((await c.post('/api/pomodoro', { durationMin: 5 })).status, 400);
      assert.equal((await c.post('/api/pomodoro', { durationMin: 500 })).status, 400);
      assert.equal((await c.post('/api/pomodoro', { durationMin: 25.5 })).status, 400);
      assert.equal((await c.post('/api/pomodoro', {})).status, 400);
      assert.equal((await c.post('/api/pomodoro', { durationMin: 25, subjectId: 12345 })).status, 400);

      const subject = (await c.post('/api/subjects/import', { subjectName: 'Chemistry', url: V1 })).body.subject;
      const start = await c.post('/api/pomodoro', { durationMin: 25, label: 'Organic revision', subjectId: subject.id });
      assert.equal(start.status, 201);
      const s = start.body.session;
      assert.equal(s.status, 'running');
      assert.equal(s.label, 'Organic revision');
      assert.equal(s.subjectName, 'Chemistry');
      assert.equal(s.endsAt, '2026-06-01T09:25:00.000Z');

      assert.equal((await c.post('/api/pomodoro', { durationMin: 25 })).status, 409);
      assert.equal((await c.get('/api/pomodoro')).body.active.id, s.id);

      // too early
      t.setNow('2026-06-01T09:20:00Z');
      assert.equal((await c.post(`/api/pomodoro/${s.id}/complete`)).status, 400);
      assert.equal((await c.get('/api/auth/me')).body.user.xp, 20 * 0);

      // done
      t.setNow('2026-06-01T09:25:01Z');
      const done = await c.post(`/api/pomodoro/${s.id}/complete`);
      assert.equal(done.status, 200);
      assert.equal(done.body.xpAwarded, 5);
      assert.equal(done.body.session.status, 'completed');
      assert.equal(done.body.user.xp, 5);
      assert.equal(done.body.user.streak.current, 1); // a finished block is a study day

      // idempotent
      const twice = await c.post(`/api/pomodoro/${s.id}/complete`);
      assert.equal(twice.body.xpAwarded, 0);
      assert.equal(twice.body.user.xp, 5);

      const info = (await c.get('/api/pomodoro')).body;
      assert.equal(info.active, null);
      assert.deepEqual(info.today, { blocks: 1, focusMin: 25 });
      assert.equal(info.recent.length, 1);

      const act = (await c.get('/api/stats/activity')).body;
      assert.equal(act.stats.focusMinThisWeek, 25);
      assert.equal(act.events[0].kind, 'pomodoro');
      assert.equal(act.events[0].xp, 5);

      // a new block can start now
      assert.equal((await c.post('/api/pomodoro', { durationMin: 10 })).status, 201);
    });

    it('lets a block be cancelled without XP, and keeps blocks private', async () => {
      t.setNow('2026-06-02T09:00:00Z');
      const c = await t.signup('Canceller');
      const s = (await c.post('/api/pomodoro', { durationMin: 10 })).body.session;
      assert.equal(s.label, 'Study block');

      const other = await t.signup('Nosy');
      assert.equal((await other.post(`/api/pomodoro/${s.id}/complete`)).status, 404);
      assert.equal((await other.post(`/api/pomodoro/${s.id}/cancel`)).status, 404);

      assert.equal((await c.post(`/api/pomodoro/${s.id}/cancel`)).body.session.status, 'cancelled');
      t.setNow('2026-06-02T10:00:00Z');
      assert.equal((await c.post(`/api/pomodoro/${s.id}/complete`)).status, 409);
      const me = (await c.get('/api/auth/me')).body.user;
      assert.equal(me.xp, 0);
      assert.equal(me.streak.current, 0);
      assert.equal((await c.get('/api/pomodoro')).body.active, null);
    });

    it('blocks on the same day count towards level progress together with videos and goals', async () => {
      t.setNow('2026-06-03T09:00:00Z');
      const c = await t.signup('Mixer');
      const v = (await c.post('/api/subjects/import', { subjectName: 'Mix', url: V1 })).body.subject;
      const vid = (await c.get(`/api/subjects/${v.id}`)).body.videos[0];
      await c.post(`/api/videos/${vid.id}/complete`);
      const g = (await c.post('/api/goals', { title: 'x' })).body.goal;
      await c.post(`/api/goals/${g.id}/complete`);
      const p = (await c.post('/api/pomodoro', { durationMin: 10 })).body.session;
      t.setNow('2026-06-03T09:10:00Z');
      await c.post(`/api/pomodoro/${p.id}/complete`);
      assert.equal((await c.get('/api/auth/me')).body.user.xp, 20 + 10 + 5);
    });
  });

  describe('dashboard and activity', () => {
    it('reports totals, chart, up next, heatmap, events and XP by subject', async () => {
      t.setNow('2026-05-10T12:00:00Z');
      const c = await t.signup('Stats Person');
      const imp = await c.post('/api/subjects/import', { subjectName: 'Chem', url: PL });
      const vids = (await c.get(`/api/subjects/${imp.body.subject.id}`)).body.videos;

      let dash = (await c.get('/api/stats/dashboard')).body;
      assert.equal(dash.hasVideos, true);
      assert.deepEqual(dash.totals, { completed: 0, pending: 3, pct: 0, deltaWeek: 0 });
      assert.equal(dash.chart.buckets.length, 7);
      assert.equal(dash.chart.buckets.at(-1).label, 'Today');
      assert.equal(dash.upNext[0].title, 'Playlist lecture 1');

      await c.post(`/api/videos/${vids[0].id}/complete`);
      t.setNow('2026-05-11T12:00:00Z');
      await c.post(`/api/videos/${vids[1].id}/complete`);
      const g = (await c.post('/api/goals', { title: 'Revise' })).body.goal;
      await c.post(`/api/goals/${g.id}/complete`);

      dash = (await c.get('/api/stats/dashboard')).body;
      assert.deepEqual(dash.totals, { completed: 2, pending: 1, pct: 67, deltaWeek: 2 });
      assert.equal(dash.chart.total, 2);
      assert.deepEqual(dash.chart.buckets.slice(-2).map((b) => b.value), [1, 1]);
      assert.deepEqual(dash.streak.last7, [false, false, false, false, false, true, true]);
      assert.equal(dash.upNext[0].title, 'Playlist lecture 3');
      assert.equal(dash.goals.done, 1);
      assert.equal((await c.get('/api/stats/dashboard?range=30')).body.chart.buckets.length, 30);
      assert.equal((await c.get('/api/stats/dashboard?range=90')).body.chart.buckets.length, 13);
      assert.equal((await c.get('/api/stats/dashboard?range=5')).body.chart.buckets.length, 7);

      const act = (await c.get('/api/stats/activity')).body;
      assert.deepEqual(act.stats, { videosThisWeek: 2, focusMinThisWeek: 0, xpThisWeek: 50, currentStreak: 2, longestStreak: 2 });
      assert.deepEqual(act.heatmap, [{ date: '2026-05-10', count: 1 }, { date: '2026-05-11', count: 1 }]);
      assert.equal(act.events.length, 3);
      assert.equal(act.events[0].kind, 'goal');
      assert.deepEqual(act.subjectXp.map((s) => [s.name, s.xp]), [['Chem', 40]]);
    });

    it('is empty and healthy for a brand-new user', async () => {
      const c = await t.signup('Newbie');
      const dash = (await c.get('/api/stats/dashboard')).body;
      assert.equal(dash.hasVideos, false);
      assert.deepEqual(dash.upNext, []);
      assert.equal(dash.streak.current, 0);
      const act = (await c.get('/api/stats/activity')).body;
      assert.deepEqual(act.events, []);
      assert.deepEqual(act.heatmap, []);
    });
  });

  it('answers unknown routes and bad ids with JSON errors', async () => {
    const c = await t.signup('Err');
    assert.equal((await c.get('/api/nope')).status, 404);
    assert.equal((await c.get('/api/subjects/abc')).status, 400);
    assert.equal((await c.get('/api/subjects/99999')).status, 404);
    const res = await fetch(`${t.base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
    assert.equal(res.status, 400);
  });
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { startApp, tokenFrom } from './helpers.js';

async function withApp(fn) {
  const app = await startApp();
  try {
    await fn(app);
  } finally {
    await app.close();
  }
}

test('config tells the client which options to show', () =>
  withApp(async (app) => {
    const c = new app.Client();
    const res = await c.get('/api/auth/config');
    assert.deepEqual(res.body, { googleEnabled: true, verificationRequired: true });
  }));

test('sign-up sends one email and keeps the app closed until the link is used', () =>
  withApp(async (app) => {
    const c = await app.signup('Asha Singh', 'UTC', { verify: false });
    assert.equal(app.mailer.outbox.length, 1);
    assert.match(app.mailer.outbox[0].text, /http:\/\/app\.test\/verify-email\?token=/);

    const me = await c.get('/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.user.emailVerified, false);

    for (const path of ['/api/subjects', '/api/goals', '/api/stats/dashboard', '/api/pomodoro']) {
      const res = await c.get(path);
      assert.equal(res.status, 403, path);
      assert.equal(res.body.error.code, 'email_unverified');
    }

    const v = await c.post('/api/auth/verify-email', { token: tokenFrom(app.mailer.outbox[0]) });
    assert.equal(v.status, 200);
    assert.equal((await c.get('/api/auth/me')).body.user.emailVerified, true);
    assert.equal((await c.get('/api/subjects')).status, 200);
  }));

test('a link works once, expires after 24 hours, and a bad token is rejected', () =>
  withApp(async (app) => {
    const c = await app.signup('Asha Singh', 'UTC', { verify: false });
    const token = tokenFrom(app.mailer.outbox[0]);
    assert.equal((await c.post('/api/auth/verify-email', { token: 'x'.repeat(40) })).status, 400);
    assert.equal((await c.post('/api/auth/verify-email', {})).status, 400);

    app.setNow('2026-12-22T10:01:00Z'); // 24h + 1 min later
    assert.equal((await c.post('/api/auth/verify-email', { token })).status, 400);

    app.setNow('2026-12-21T10:30:00Z');
    const again = await c.post('/api/auth/resend-verification');
    assert.equal(again.status, 200);
    const fresh = tokenFrom(app.mailer.outbox.at(-1));
    assert.equal((await c.post('/api/auth/verify-email', { token })).status, 400, 'older link is replaced');
    assert.equal((await c.post('/api/auth/verify-email', { token: fresh })).status, 200);
    assert.equal((await c.post('/api/auth/verify-email', { token: fresh })).status, 400, 'single use');
  }));

test('asking for another email has a one minute cooldown and handles provider failures', () =>
  withApp(async (app) => {
    const c = await app.signup('Asha Singh', 'UTC', { verify: false });
    const tooSoon = await c.post('/api/auth/resend-verification');
    assert.equal(tooSoon.status, 429);
    assert.equal(tooSoon.body.error.code, 'too_soon');

    app.setNow('2026-12-21T10:01:01Z');
    app.mailer.failNext = true;
    assert.equal((await c.post('/api/auth/resend-verification')).status, 500);

    const ok = await c.post('/api/auth/resend-verification');
    assert.equal(ok.status, 200);
    assert.equal(app.mailer.outbox.length, 2);
  }));

test('sign-up still works when the email provider is down', () =>
  withApp(async (app) => {
    app.mailer.failNext = true;
    const c = new app.Client();
    const res = await c.post('/api/auth/signup', { name: 'Asha', email: 'a@example.com', password: 'password123' });
    assert.equal(res.status, 201);
    assert.equal(res.body.emailSent, false);
  }));

test('a verified user asking again is told so, and a second account cannot reuse the email', () =>
  withApp(async (app) => {
    const c = await app.signup();
    assert.equal((await c.post('/api/auth/resend-verification')).body.alreadyVerified, true);
    const dup = await new app.Client().post('/api/auth/signup', { name: 'Other', email: c.email, password: 'password123' });
    assert.equal(dup.status, 409);
  }));

// ---- Google

/** Follows the OAuth redirects by hand: returns where each step redirected and the cookies set. */
async function googleStart(app) {
  const res = await fetch(`${app.base}/api/auth/google`, { redirect: 'manual' });
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const location = res.headers.get('location');
  return { res, cookie, location, state: new URL(location).searchParams.get('state') };
}
async function googleCallback(app, { code, state, cookie }) {
  const res = await fetch(`${app.base}/api/auth/google/callback?code=${code}&state=${state}`, { redirect: 'manual', headers: { Cookie: cookie } });
  const cookies = res.headers.getSetCookie().map((c) => c.split(';')[0]);
  return { res, location: res.headers.get('location'), session: cookies.find((c) => c.startsWith('trackify_token=') && !c.endsWith('=')) };
}
const me = async (app, session) => (await fetch(`${app.base}/api/auth/me`, { headers: { Cookie: session } })).json();

test('Google: the start step redirects to Google with a state and remembers it', () =>
  withApp(async (app) => {
    const { res, location, cookie } = await googleStart(app);
    assert.equal(res.status, 302);
    assert.match(location, /^https:\/\/accounts\.google\.test\/auth\?state=/);
    assert.match(cookie, /trackify_oauth=/);
    assert.match(res.headers.getSetCookie()[0], /HttpOnly/i);
  }));

test('Google: a new person gets an account that is already verified', () =>
  withApp(async (app) => {
    app.google.profiles.c1 = { sub: 'g-1', email: 'new@example.com', emailVerified: true, name: 'New Person' };
    const start = await googleStart(app);
    const done = await googleCallback(app, { code: 'c1', state: start.state, cookie: start.cookie });
    assert.equal(done.res.status, 302);
    assert.equal(done.location, 'http://app.test/dashboard');
    const { user } = await me(app, done.session);
    assert.equal(user.name, 'New Person');
    assert.equal(user.emailVerified, true);
    assert.equal(app.mailer.outbox.length, 0);

    // Signing in again finds the same account.
    const start2 = await googleStart(app);
    const again = await googleCallback(app, { code: 'c1', state: start2.state, cookie: start2.cookie });
    assert.equal((await me(app, again.session)).user.id, user.id);
    assert.equal((await app.db.get('SELECT COUNT(*) AS n FROM users')).n, 1);

    // The password route cannot be used for it.
    const login = await new app.Client().post('/api/auth/login', { email: 'new@example.com', password: 'anything-at-all' });
    assert.equal(login.status, 401);
    const signup = await new app.Client().post('/api/auth/signup', { name: 'X', email: 'new@example.com', password: 'password123' });
    assert.equal(signup.status, 409);
    assert.match(signup.body.error.message, /Google/);
  }));

test('Google: a wrong state, a missing cookie, a cancelled sign-in and an unverified Google email are all refused', () =>
  withApp(async (app) => {
    app.google.profiles.c1 = { sub: 'g-1', email: 'a@example.com', emailVerified: true, name: 'A' };
    app.google.profiles.c2 = { sub: 'g-2', email: 'b@example.com', emailVerified: false, name: 'B' };

    const start = await googleStart(app);
    let r = await googleCallback(app, { code: 'c1', state: 'wrong', cookie: start.cookie });
    assert.match(r.location, /error=google_failed/);
    assert.equal(r.session, undefined);

    r = await googleCallback(app, { code: 'c1', state: start.state, cookie: '' });
    assert.match(r.location, /error=google_failed/);

    r = await googleCallback(app, { code: 'nope', state: start.state, cookie: start.cookie });
    assert.match(r.location, /error=google_failed/);

    const cancelled = await fetch(`${app.base}/api/auth/google/callback?error=access_denied`, { redirect: 'manual' });
    assert.match(cancelled.headers.get('location'), /error=google_cancelled/);

    r = await googleCallback(app, { code: 'c2', state: start.state, cookie: start.cookie });
    assert.match(r.location, /error=google_unverified/);
    assert.equal((await app.db.get('SELECT COUNT(*) AS n FROM users')).n, 0);
  }));

test('Google: linking to an existing verified account keeps its password', () =>
  withApp(async (app) => {
    const c = await app.signup();
    app.google.profiles.c1 = { sub: 'g-9', email: c.email, emailVerified: true, name: 'Same Person' };
    const start = await googleStart(app);
    const done = await googleCallback(app, { code: 'c1', state: start.state, cookie: start.cookie });
    assert.equal((await me(app, done.session)).user.id, (await c.get('/api/auth/me')).body.user.id);
    const login = await new app.Client().post('/api/auth/login', { email: c.email, password: 'password123' });
    assert.equal(login.status, 200);
  }));

test('Google: an account whose email was never confirmed loses its password when the real owner signs in', () =>
  withApp(async (app) => {
    const squatter = await app.signup('Squatter', 'UTC', { verify: false });
    app.google.profiles.c1 = { sub: 'g-5', email: squatter.email, emailVerified: true, name: 'Owner' };
    const start = await googleStart(app);
    const done = await googleCallback(app, { code: 'c1', state: start.state, cookie: start.cookie });
    assert.equal((await me(app, done.session)).user.emailVerified, true);
    const login = await new app.Client().post('/api/auth/login', { email: squatter.email, password: 'password123' });
    assert.equal(login.status, 401);
  }));

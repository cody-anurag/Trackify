import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDb } from '../src/db.js';
import { parseYoutubeUrl, thumbnailFor } from '../src/services/youtube.js';

const id11 = (prefix, n) => `${prefix}${String(n).padStart(11 - prefix.length, '0')}`;

/** Stands in for YouTube: videos get a 10 minute duration, playlists have 3 videos. */
export function fakeYoutube() {
  const video = (youtubeId, title) => ({ youtubeId, title, channel: 'Test Channel', durationSec: 600, thumbnailUrl: thumbnailFor(youtubeId) });
  return {
    async resolve(link) {
      const target = parseYoutubeUrl(link);
      if (target.type === 'video') {
        if (target.id === 'missingvideo') throw Object.assign(new Error('x'), { status: 404 });
        return { type: 'video', unavailable: 0, truncated: false, videos: [video(target.id, `Video ${target.id}`)] };
      }
      return { type: 'playlist', unavailable: 1, truncated: false, videos: [1, 2, 3].map((n) => video(id11('pl', n), `Playlist lecture ${n}`)) };
    },
  };
}

/** Stands in for the email provider: keeps every email so a test can read the link. */
export function fakeMailer() {
  const outbox = [];
  return {
    outbox,
    failNext: false,
    async send(mail) {
      if (this.failNext) {
        this.failNext = false;
        throw new Error('mail down');
      }
      outbox.push(mail);
    },
  };
}
export const tokenFrom = (mail) => decodeURIComponent(/token=([^\s"&]+)/.exec(mail.text)[1]);

/** Stands in for Google: `profiles[code]` is what Google would answer for that code. */
export function fakeGoogle() {
  const profiles = {};
  return {
    profiles,
    authUrl: ({ state }) => `https://accounts.google.test/auth?state=${state}`,
    async exchange({ code }) {
      if (!profiles[code]) throw new Error('bad code');
      return profiles[code];
    },
  };
}

export async function startApp(initial = '2026-12-21T10:00:00Z') {
  const state = { now: new Date(initial) };
  const mailer = fakeMailer();
  const google = fakeGoogle();
  const db = await openDb({ url: ':memory:' });
  const config = loadConfig({ NODE_ENV: 'test', JWT_SECRET: 'j'.repeat(40), DISABLE_RATE_LIMIT: '1', CLIENT_DIST: '/nonexistent', MAIL_PROVIDER: 'log', REQUIRE_EMAIL_VERIFICATION: '1', PUBLIC_URL: 'http://app.test', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' });
  const app = createApp({ db, config, youtube: fakeYoutube(), mailer, google, clock: () => state.now });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  class Client {
    cookie = '';
    headers = {};
    async req(method, path, body, extra = {}) {
      const res = await fetch(base + path, {
        method,
        headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}), ...this.headers, ...extra },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const set = res.headers.getSetCookie?.() ?? [];
      for (const c of set) {
        const pair = c.split(';')[0];
        this.cookie = pair.endsWith('=') ? '' : pair;
      }
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
    }
    get = (p, h) => this.req('GET', p, undefined, h);
    post = (p, b, h) => this.req('POST', p, b ?? {}, h);
    put = (p, b) => this.req('PUT', p, b);
    del = (p) => this.req('DELETE', p);
  }

  let n = 0;
  return {
    db,
    state,
    base,
    mailer,
    google,
    Client,
    setNow: (iso) => {
      state.now = new Date(iso);
    },
    async signup(name = 'Asha Singh', tz = 'UTC', { verify = true } = {}) {
      n += 1;
      const c = new Client();
      c.headers['X-Timezone'] = tz;
      const res = await c.post('/api/auth/signup', { name, email: `user${n}@example.com`, password: 'password123' });
      if (res.status !== 201) throw new Error(`signup failed: ${JSON.stringify(res.body)}`);
      if (verify) {
        const v = await c.post('/api/auth/verify-email', { token: tokenFrom(mailer.outbox.at(-1)) });
        if (v.status !== 200) throw new Error(`verify failed: ${JSON.stringify(v.body)}`);
      }
      c.email = `user${n}@example.com`;
      return c;
    },
    close: () => new Promise((resolve) => server.close(() => { db.close(); resolve(); })),
  };
}

import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const int = (value, fallback) => {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) ? n : fallback;
};
const bool = (value, fallback) => (value === undefined || value === '' ? fallback : ['1', 'true', 'yes'].includes(String(value).toLowerCase()));

/** Reads and validates configuration. `overrides` is used by the tests. */
export function loadConfig(overrides = {}) {
  const env = { ...process.env, ...overrides };
  const isProd = env.NODE_ENV === 'production';

  let jwtSecret = env.JWT_SECRET;
  if (!jwtSecret || jwtSecret.length < 32) {
    if (isProd) {
      throw new Error('JWT_SECRET must be set to a random string of at least 32 characters in production.');
    }
    jwtSecret = 'dev-only-secret-change-me-dev-only-secret';
    if (env.NODE_ENV !== 'test') console.warn('[trackify] JWT_SECRET is not set: using an insecure development secret.');
  }

  const clientOrigins = (env.CLIENT_ORIGIN ?? 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const publicUrl = (env.PUBLIC_URL || clientOrigins[0]).replace(/\/+$/, '');

  const mail = {
    provider: (env.MAIL_PROVIDER || '').toLowerCase(), // brevo | resend | log (prints the link, for development)
    apiKey: env.MAIL_API_KEY || '',
    from: env.MAIL_FROM || '',
    fromName: env.MAIL_FROM_NAME || 'Trackify',
  };
  if (mail.provider && !['brevo', 'resend', 'log'].includes(mail.provider)) {
    throw new Error('MAIL_PROVIDER must be brevo, resend or log.');
  }
  if (['brevo', 'resend'].includes(mail.provider) && (!mail.apiKey || !mail.from)) {
    throw new Error(`MAIL_PROVIDER=${mail.provider} needs MAIL_API_KEY and MAIL_FROM.`);
  }
  // Verification is on whenever email sending is configured, unless REQUIRE_EMAIL_VERIFICATION says otherwise.
  const requireEmailVerification = bool(env.REQUIRE_EMAIL_VERIFICATION, Boolean(mail.provider));
  if (requireEmailVerification && !mail.provider && env.NODE_ENV !== 'test') {
    throw new Error('REQUIRE_EMAIL_VERIFICATION needs MAIL_PROVIDER (brevo, resend or log).');
  }

  const google = { clientId: env.GOOGLE_CLIENT_ID || '', clientSecret: env.GOOGLE_CLIENT_SECRET || '' };
  google.enabled = Boolean(google.clientId && google.clientSecret);

  return {
    isProd,
    publicUrl,
    mail,
    requireEmailVerification,
    google,
    port: int(env.PORT, 3001),
    // Turso (production): TURSO_DATABASE_URL=libsql://<db>.turso.io plus TURSO_AUTH_TOKEN.
    // Otherwise a local SQLite file (development): DATABASE_PATH, default server/data/backly.db.
    dbUrl: env.TURSO_DATABASE_URL || (env.DATABASE_PATH ? path.resolve(env.DATABASE_PATH) : path.join(serverRoot, 'data', 'backly.db')),
    dbAuthToken: env.TURSO_AUTH_TOKEN || '',
    jwtSecret,
    cookieSecure: bool(env.COOKIE_SECURE, isProd),
    clientOrigins,
    clientDist: env.CLIENT_DIST ? path.resolve(env.CLIENT_DIST) : path.resolve(serverRoot, '..', 'client', 'dist'),
    youtubeApiKey: env.YOUTUBE_API_KEY || '',
    maxPlaylistVideos: int(env.MAX_PLAYLIST_VIDEOS, 200),
    trustProxy: env.TRUST_PROXY === undefined ? false : /^\d+$/.test(env.TRUST_PROXY) ? Number(env.TRUST_PROXY) : bool(env.TRUST_PROXY, false),
    rateLimit: bool(env.DISABLE_RATE_LIMIT, false) ? false : true,
  };
}

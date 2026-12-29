import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDb } from './db.js';
import { createGoogleService } from './services/google.js';
import { createMailer } from './services/mailer.js';
import { createYoutubeService } from './services/youtube.js';

const config = loadConfig();
const db = await openDb({ url: config.dbUrl, authToken: config.dbAuthToken });
const youtube = createYoutubeService({ apiKey: config.youtubeApiKey, maxPlaylistVideos: config.maxPlaylistVideos });
const mailer = createMailer(config.mail);
const google = config.google.enabled
  ? createGoogleService({ clientId: config.google.clientId, clientSecret: config.google.clientSecret, redirectUri: `${config.publicUrl}/api/auth/google/callback` })
  : null;
const app = createApp({ db, config, youtube, mailer, google });

if (!config.youtubeApiKey) {
  console.warn('[trackify] YOUTUBE_API_KEY is not set: only single videos can be added, and their durations are filled in on first play.');
}

if (config.requireEmailVerification) console.log(`[trackify] Email verification is on (${config.mail.provider}).`);
else console.warn('[trackify] Email verification is off: set MAIL_PROVIDER to turn it on.');
if (google) console.log(`[trackify] Google sign-in is on. Redirect URI: ${config.publicUrl}/api/auth/google/callback`);
const server = app.listen(config.port, () => {
  console.log(`[trackify] API listening on http://localhost:${config.port} (database: ${config.dbUrl.startsWith('libsql:') ? 'Turso' : 'local file'})`);
});

function shutdown(signal) {
  console.log(`[trackify] ${signal} received, shutting down...`);
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { clockContext, errorHandler, notFoundHandler, originGuard, requireAuth, requireVerified } from './middleware/core.js';
import { authRoutes } from './routes/auth.js';
import { goalRoutes } from './routes/goals.js';
import { pomodoroRoutes } from './routes/pomodoro.js';
import { statsRoutes } from './routes/stats.js';
import { subjectRoutes } from './routes/subjects.js';
import { videoRoutes } from './routes/videos.js';

/**
 * Builds the Express app. Everything it depends on is passed in, so the tests can use an
 * in-memory database, a fake YouTube service and a fake clock.
 */
export function createApp({ db, config, youtube, mailer = null, google = null, clock = () => new Date() }) {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', config.trustProxy);

  app.use(
    helmet({
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' }, // YouTube embeds need a referrer
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", 'https://www.youtube.com', 'https://s.ytimg.com'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:', 'https://i.ytimg.com', 'https://i9.ytimg.com'],
          frameSrc: ['https://www.youtube-nocookie.com', 'https://www.youtube.com'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: config.isProd && config.cookieSecure ? [] : null,
        },
      },
    }),
  );
  if (config.clientOrigins.length > 0 && !config.isProd) {
    app.use('/api', cors({ origin: config.clientOrigins, credentials: true }));
  }
  app.use(express.json({ limit: '50kb' }));
  app.use(cookieParser());
  app.use('/api', clockContext(clock), originGuard(config));

  const limiter = (windowMs, limit) =>
    config.rateLimit
      ? rateLimit({ windowMs, limit, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: { code: 'rate_limited', message: 'Too many requests. Please slow down and try again shortly.' } } })
      : (_req, _res, next) => next();
  const authLimiter = limiter(15 * 60 * 1000, 30);

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api', limiter(60 * 1000, 600));
  app.use('/api/auth', authRoutes({ db, config, authLimiter, mailer, google }));

  const guard = [requireAuth(config, db), requireVerified(config)];
  app.use('/api/subjects', guard, subjectRoutes({ db, youtube }));
  app.use('/api/videos', guard, videoRoutes({ db, config }));
  app.use('/api/goals', guard, goalRoutes({ db }));
  app.use('/api/pomodoro', guard, pomodoroRoutes({ db }));
  app.use('/api/stats', guard, statsRoutes({ db }));
  app.use('/api', notFoundHandler);

  // Production: serve the built React app and fall back to index.html for client-side routes.
  const indexHtml = path.join(config.clientDist, 'index.html');
  if (fs.existsSync(indexHtml)) {
    app.use(express.static(config.clientDist, { index: false, maxAge: '1h' }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
      return res.sendFile(indexHtml);
    });
  }

  app.use(errorHandler);
  return app;
}

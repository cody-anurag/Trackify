import jwt from 'jsonwebtoken';
import { HttpError, unauthorized } from '../errors.js';
import { dayInTz, resolveTimezone } from '../time.js';

export const COOKIE_NAME = 'trackify_token';

export function cookieOptions(config) {
  return { httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, path: '/', maxAge: 30 * 24 * 60 * 60 * 1000 };
}

export function signToken(config, userId) {
  return jwt.sign({ sub: String(userId) }, config.jwtSecret, { algorithm: 'HS256', expiresIn: '30d' });
}

/** Rejects state-changing requests that come from another website. */
export function originGuard(config) {
  return (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin');
    if (!origin) return next();
    let host;
    try {
      host = new URL(origin).host;
    } catch {
      return next(new HttpError(403, 'Forbidden.', 'forbidden'));
    }
    if (host === req.get('host') || config.clientOrigins.includes(origin)) return next();
    return next(new HttpError(403, 'Forbidden.', 'forbidden'));
  };
}

/** Sets req.now, req.tz and req.today (the user's calendar day). */
export function clockContext(clock) {
  return (req, _res, next) => {
    req.now = clock();
    req.clientTz = resolveTimezone(req.get('x-timezone'));
    req.tz = req.clientTz ?? 'UTC';
    req.today = dayInTz(req.now, req.tz);
    next();
  };
}

/** Loads req.user from the cookie. Also keeps the stored time zone in sync with the browser. */
export function requireAuth(config, db) {
  return async (req, _res, next) => {
    const token = req.cookies?.[COOKIE_NAME];
    if (!token) return next(unauthorized());
    let payload;
    try {
      payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
    } catch {
      return next(unauthorized('Your session has expired. Please log in again.'));
    }
    try {
      const user = await db.get('SELECT id, timezone, email_verified_at FROM users WHERE id = ?', Number(payload.sub));
      if (!user) return next(unauthorized());
      if (!req.clientTz) {
        req.tz = resolveTimezone(user.timezone) ?? 'UTC';
        req.today = dayInTz(req.now, req.tz);
      } else if (user.timezone !== req.clientTz) {
        await db.run('UPDATE users SET timezone = ? WHERE id = ?', req.clientTz, user.id);
      }
      req.userId = user.id;
      req.emailVerified = Boolean(user.email_verified_at);
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

/** When email verification is on, the app's data routes are closed to accounts that have not confirmed their email. */
export function requireVerified(config) {
  return (req, _res, next) => {
    if (config.requireEmailVerification && !req.emailVerified) {
      return next(new HttpError(403, 'Please confirm your email address to continue.', 'email_unverified'));
    }
    return next();
  };
}

export function notFoundHandler(_req, _res, next) {
  next(new HttpError(404, 'Not found.', 'not_found'));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message } });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'bad_json', message: 'Invalid JSON body.' } });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'too_large', message: 'Request body is too large.' } });
  }
  console.error('[trackify] Unhandled error:', err);
  return res.status(500).json({ error: { code: 'internal', message: 'Something went wrong on our side.' } });
}

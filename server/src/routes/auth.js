import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { HttpError, conflict, unauthorized } from '../errors.js';
import { COOKIE_NAME, cookieOptions, requireAuth, signToken } from '../middleware/core.js';
import { parse } from '../middleware/validate.js';
import { RESEND_COOLDOWN_MS, consumeToken, issueToken, resendWaitMs } from '../services/emailTokens.js';
import { newPkce, newState } from '../services/google.js';
import { verificationEmail } from '../services/mailer.js';
import { userSummary } from '../services/users.js';

const signupSchema = z.object({
  name: z.string({ error: 'Enter your name.' }).trim().min(1, 'Enter your name.').max(60, 'Name is too long.'),
  email: z.string({ error: 'Enter your email.' }).trim().toLowerCase().email('Enter a valid email address.').max(254),
  password: z
    .string({ error: 'Enter a password.' })
    .min(8, 'Password must be at least 8 characters.')
    .max(72, 'Password must be at most 72 characters.'),
});
const loginSchema = z.object({
  email: z.string({ error: 'Enter your email.' }).trim().toLowerCase().email('Enter a valid email address.'),
  password: z.string({ error: 'Enter your password.' }).min(1, 'Enter your password.').max(72),
});
const verifySchema = z.object({ token: z.string({ error: 'This link is invalid.' }).min(10, 'This link is invalid.').max(200, 'This link is invalid.') });

// Used to keep login timing the same whether or not the email exists.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

const OAUTH_COOKIE = 'trackify_oauth';
const oauthCookie = (config) => ({ httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, path: '/api/auth' });

/** A hash nobody knows the password for: used for accounts that sign in with Google. */
const unusablePasswordHash = () => bcrypt.hash(randomBytes(32).toString('hex'), 10);

export function authRoutes({ db, config, authLimiter, mailer = null, google = null }) {
  const router = Router();

  /** Emails a fresh confirmation link. Throws a 502 when the email provider fails. */
  async function sendVerification(user, now) {
    if (!mailer) return;
    const token = await issueToken(db, user.id, now);
    const mail = verificationEmail({ name: user.name, url: `${config.publicUrl}/verify-email?token=${encodeURIComponent(token)}` });
    try {
      await mailer.send({ to: user.email, ...mail });
    } catch (err) {
      // Nothing was delivered, so do not make the user wait out the cooldown.
      await db.run('DELETE FROM email_tokens WHERE user_id = ?', user.id);
      throw err;
    }
  }

  // What the login screen needs to know: which options to show.
  router.get('/config', (_req, res) => {
    res.json({ googleEnabled: Boolean(google), verificationRequired: config.requireEmailVerification });
  });

  router.post('/signup', authLimiter, async (req, res) => {
    const { name, email, password } = parse(signupSchema, req.body);
    const existing = await db.get('SELECT google_id FROM users WHERE email = ?', email);
    if (existing) {
      throw conflict(
        existing.google_id
          ? 'This email is registered with Google. Use "Continue with Google" to log in.'
          : 'An account with this email already exists. Try logging in.',
      );
    }
    const hash = await bcrypt.hash(password, 12);
    let id;
    try {
      id = (await db.run('INSERT INTO users (name, email, password_hash, timezone, created_at) VALUES (?, ?, ?, ?, ?)', name, email, hash, req.clientTz ?? 'UTC', req.now.toISOString())).lastInsertRowid;
    } catch (err) {
      if (String(err.code).startsWith('SQLITE_CONSTRAINT')) throw conflict('An account with this email already exists. Try logging in.');
      throw err;
    }
    res.cookie(COOKIE_NAME, signToken(config, id), cookieOptions(config));

    // A failed email must not break sign-up: the account exists and the user can ask for another email.
    let emailSent = false;
    if (config.requireEmailVerification) {
      try {
        await sendVerification({ id: Number(id), name, email }, req.now);
        emailSent = true;
      } catch (err) {
        console.error('[trackify] Could not send the verification email:', err.message);
      }
    }
    res.status(201).json({ user: await userSummary(db, Number(id), req.today), emailSent });
  });

  router.post('/login', authLimiter, async (req, res) => {
    const { email, password } = parse(loginSchema, req.body);
    const row = await db.get('SELECT id, password_hash FROM users WHERE email = ?', email);
    const ok = await bcrypt.compare(password, row?.password_hash ?? DUMMY_HASH);
    if (!row || !ok) throw unauthorized('Invalid email or password.');
    if (req.clientTz) await db.run('UPDATE users SET timezone = ? WHERE id = ?', req.clientTz, row.id);
    res.cookie(COOKIE_NAME, signToken(config, row.id), cookieOptions(config));
    res.json({ user: await userSummary(db, row.id, req.today) });
  });

  router.post('/logout', (_req, res) => {
    const { maxAge, ...options } = cookieOptions(config);
    res.clearCookie(COOKIE_NAME, options);
    res.status(204).end();
  });

  router.get('/me', requireAuth(config, db), async (req, res) => {
    res.json({ user: await userSummary(db, req.userId, req.today) });
  });

  // ---- email verification

  // Opened from the email. It works without being logged in (the link may open in another browser).
  router.post('/verify-email', authLimiter, async (req, res) => {
    const { token } = parse(verifySchema, req.body);
    await consumeToken(db, token, req.now);
    res.json({ verified: true });
  });

  router.post('/resend-verification', requireAuth(config, db), authLimiter, async (req, res) => {
    if (req.emailVerified) return res.json({ alreadyVerified: true });
    if (!mailer) throw new HttpError(503, 'Email is not set up on this server.', 'mail_not_configured');
    const wait = await resendWaitMs(db, req.userId, req.now);
    if (wait > 0) throw new HttpError(429, `Please wait ${Math.ceil(wait / 1000)} seconds before asking for another email.`, 'too_soon');
    const user = await db.get('SELECT id, name, email FROM users WHERE id = ?', req.userId);
    await sendVerification(user, req.now);
    return res.json({ sent: true, cooldownSec: RESEND_COOLDOWN_MS / 1000 });
  });

  // ---- Sign in with Google

  const loginFailed = (res, code) => {
    res.clearCookie(OAUTH_COOKIE, oauthCookie(config));
    return res.redirect(`${config.publicUrl}/login?error=${code}`);
  };

  router.get('/google', authLimiter, (_req, res) => {
    if (!google) return res.redirect(`${config.publicUrl}/login?error=google_unavailable`);
    const state = newState();
    const { verifier, challenge } = newPkce();
    res.cookie(OAUTH_COOKIE, jwt.sign({ s: state, v: verifier }, config.jwtSecret, { algorithm: 'HS256', expiresIn: '10m' }), { ...oauthCookie(config), maxAge: 10 * 60 * 1000 });
    return res.redirect(google.authUrl({ state, challenge }));
  });

  router.get('/google/callback', authLimiter, async (req, res) => {
    if (!google) return loginFailed(res, 'google_unavailable');
    if (req.query.error) return loginFailed(res, 'google_cancelled');

    let saved;
    try {
      saved = jwt.verify(req.cookies?.[OAUTH_COOKIE] ?? '', config.jwtSecret, { algorithms: ['HS256'] });
    } catch {
      return loginFailed(res, 'google_failed');
    }
    const { state, code } = req.query;
    if (typeof state !== 'string' || typeof code !== 'string' || state !== saved.s) return loginFailed(res, 'google_failed');

    let profile;
    try {
      profile = await google.exchange({ code, verifier: saved.v });
    } catch {
      return loginFailed(res, 'google_failed');
    }
    if (!profile.emailVerified) return loginFailed(res, 'google_unverified');

    let userId;
    try {
      const freshHash = await unusablePasswordHash();
      userId = await db.transaction(async (tx) => {
        const byGoogle = await tx.get('SELECT id FROM users WHERE google_id = ?', profile.sub);
        if (byGoogle) return byGoogle.id;

        const byEmail = await tx.get('SELECT id, google_id, email_verified_at FROM users WHERE email = ?', profile.email);
        if (byEmail) {
          if (byEmail.google_id) throw new Error('email already linked to another Google account');
          // An account whose email was never confirmed may have been created by someone else, so its password is thrown away.
          await tx.run(
            'UPDATE users SET google_id = ?, email_verified_at = COALESCE(email_verified_at, ?), password_hash = CASE WHEN email_verified_at IS NULL THEN ? ELSE password_hash END WHERE id = ?',
            profile.sub,
            req.now.toISOString(),
            freshHash,
            byEmail.id,
          );
          return byEmail.id;
        }

        const name = (profile.name || profile.email.split('@')[0]).slice(0, 60);
        const info = await tx.run(
          'INSERT INTO users (name, email, password_hash, timezone, google_id, email_verified_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          name,
          profile.email,
          freshHash,
          'UTC', // the browser's time zone is sent (and saved) with its first request after this redirect
          profile.sub,
          req.now.toISOString(),
          req.now.toISOString(),
        );
        return Number(info.lastInsertRowid);
      });
    } catch (err) {
      console.error('[trackify] Google sign-in failed:', err.message);
      return loginFailed(res, 'google_failed');
    }

    res.clearCookie(OAUTH_COOKIE, oauthCookie(config));
    res.cookie(COOKIE_NAME, signToken(config, userId), cookieOptions(config));
    return res.redirect(`${config.publicUrl}/dashboard`);
  });

  return router;
}

import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { conflict, unauthorized } from '../errors.js';
import { COOKIE_NAME, cookieOptions, requireAuth, signToken } from '../middleware/core.js';
import { parse } from '../middleware/validate.js';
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

// Used to keep login timing the same whether or not the email exists.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

export function authRoutes({ db, config, authLimiter }) {
  const router = Router();

  router.post('/signup', authLimiter, async (req, res) => {
    const { name, email, password } = parse(signupSchema, req.body);
    if (await db.get('SELECT 1 AS x FROM users WHERE email = ?', email)) {
      throw conflict('An account with this email already exists. Try logging in.');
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
    res.status(201).json({ user: await userSummary(db, Number(id), req.today) });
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

  return router;
}

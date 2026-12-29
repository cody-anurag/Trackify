import { createHash, randomBytes } from 'node:crypto';
import { badRequest } from '../errors.js';

export const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
export const RESEND_COOLDOWN_MS = 60 * 1000;

const hash = (token) => createHash('sha256').update(token).digest('hex');

/** Makes a new verification token for a user (replacing older ones). Only a hash is stored. */
export async function issueToken(db, userId, now) {
  const token = randomBytes(32).toString('base64url');
  await db.transaction(async (tx) => {
    await tx.run('DELETE FROM email_tokens WHERE user_id = ?', userId);
    await tx.run('INSERT INTO email_tokens (user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)', userId, hash(token), new Date(now.getTime() + TOKEN_TTL_MS).toISOString(), now.toISOString());
  });
  return token;
}

/** Milliseconds the user still has to wait before another email may be sent (0 = go ahead). */
export async function resendWaitMs(db, userId, now) {
  const last = await db.get('SELECT created_at FROM email_tokens WHERE user_id = ? ORDER BY id DESC LIMIT 1', userId);
  if (!last) return 0;
  return Math.max(0, new Date(last.created_at).getTime() + RESEND_COOLDOWN_MS - now.getTime());
}

/** Marks the email as verified. Each token works once. */
export async function consumeToken(db, token, now) {
  const row = await db.get('SELECT user_id, expires_at FROM email_tokens WHERE token_hash = ?', hash(String(token)));
  if (!row || new Date(row.expires_at).getTime() < now.getTime()) {
    throw badRequest('This link is invalid or has expired. Request a new one.');
  }
  await db.transaction(async (tx) => {
    await tx.run('UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?', now.toISOString(), row.user_id);
    await tx.run('DELETE FROM email_tokens WHERE user_id = ?', row.user_id);
  });
  return row.user_id;
}

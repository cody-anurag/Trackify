import { HttpError } from '../errors.js';

/**
 * Sends email through an HTTP API (Render's free tier blocks SMTP ports).
 *   brevo  - https://www.brevo.com  (verify a sender address, no domain needed)
 *   resend - https://resend.com     (needs a verified domain to email other people)
 *   log    - prints the email to the console (development)
 * Returns { send({ to, subject, text, html }) }, or null when nothing is configured.
 */
export function createMailer({ provider, apiKey, from, fromName }, { fetchImpl = fetch } = {}) {
  if (!provider) return null;

  async function post(url, headers, body) {
    let res;
    try {
      res = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
    } catch {
      throw new HttpError(502, 'We could not send the email. Please try again in a moment.', 'mail_unreachable');
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error(`[trackify] Email provider answered ${res.status}: ${detail.slice(0, 300)}`);
      throw new HttpError(502, 'We could not send the email. Please try again in a moment.', 'mail_failed');
    }
  }

  const senders = {
    log: async ({ to, subject, text }) => {
      console.log(`\n[trackify] Email to ${to}\nSubject: ${subject}\n${text}\n`);
    },
    brevo: ({ to, subject, text, html }) =>
      post('https://api.brevo.com/v3/smtp/email', { 'api-key': apiKey }, { sender: { name: fromName, email: from }, to: [{ email: to }], subject, textContent: text, htmlContent: html }),
    resend: ({ to, subject, text, html }) =>
      post('https://api.resend.com/emails', { Authorization: `Bearer ${apiKey}` }, { from: `${fromName} <${from}>`, to: [to], subject, text, html }),
  };
  return { provider, send: senders[provider] };
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** The verification email (plain text and a simple dark-on-light HTML version). */
export function verificationEmail({ name, url }) {
  const first = escapeHtml(String(name).split(/\s+/)[0] || 'there');
  const text = `Hi ${String(name).split(/\s+/)[0] || 'there'},\n\nConfirm your email to start using Trackify:\n${url}\n\nThis link works for 24 hours. If you did not create an account, you can ignore this email.\n`;
  const html = `<div style="font-family:Helvetica,Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#111">
  <h2 style="margin:0 0 12px">Confirm your email</h2>
  <p>Hi ${first},</p>
  <p>Confirm your email address to start using Trackify.</p>
  <p style="margin:24px 0"><a href="${escapeHtml(url)}" style="background:#111;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">Confirm email</a></p>
  <p style="color:#555;font-size:13px">Or paste this link into your browser:<br>${escapeHtml(url)}</p>
  <p style="color:#555;font-size:13px">This link works for 24 hours. If you did not create an account, you can ignore this email.</p>
</div>`;
  return { subject: 'Confirm your email for Trackify', text, html };
}

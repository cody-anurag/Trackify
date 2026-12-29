import { createHash, randomBytes } from 'node:crypto';
import { HttpError } from '../errors.js';

const b64url = (buf) => buf.toString('base64url');

/** PKCE pair: the verifier stays on our side, the challenge goes to Google. */
export function newPkce() {
  const verifier = b64url(randomBytes(32));
  return { verifier, challenge: b64url(createHash('sha256').update(verifier).digest()) };
}
export const newState = () => b64url(randomBytes(24));

/**
 * "Sign in with Google" using the authorization code flow with PKCE.
 * The ID token arrives straight from Google's token endpoint over TLS, so (as OpenID Connect allows)
 * we check its claims instead of its signature.
 */
export function createGoogleService({ clientId, clientSecret, redirectUri, fetchImpl = fetch }) {
  return {
    authUrl({ state, challenge }) {
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid email profile',
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        prompt: 'select_account',
      });
      return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
    },

    /** Trades the code for the user's profile: { sub, email, emailVerified, name }. */
    async exchange({ code, verifier }) {
      let res;
      try {
        res = await fetchImpl('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: verifier }),
          signal: AbortSignal.timeout(10_000),
        });
      } catch {
        throw new HttpError(502, 'Could not reach Google.', 'google_unreachable');
      }
      if (!res.ok) {
        console.error(`[trackify] Google token endpoint answered ${res.status}: ${(await res.text().catch(() => '')).slice(0, 300)}`);
        throw new HttpError(400, 'Google sign-in failed.', 'google_failed');
      }
      const { id_token: idToken } = await res.json();
      let claims;
      try {
        claims = JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString('utf8'));
      } catch {
        throw new HttpError(400, 'Google sign-in failed.', 'google_failed');
      }
      const issuerOk = claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
      if (!issuerOk || claims.aud !== clientId || !(claims.exp * 1000 > Date.now()) || !claims.sub || !claims.email) {
        throw new HttpError(400, 'Google sign-in failed.', 'google_failed');
      }
      return { sub: String(claims.sub), email: String(claims.email).toLowerCase(), emailVerified: claims.email_verified === true || claims.email_verified === 'true', name: String(claims.name || '').trim() };
    },
  };
}

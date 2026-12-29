import { cookies } from 'next/headers';
import { getAddress, verifyMessage, type Hex } from 'viem';
import { createSiweMessage } from 'viem/siwe';
import { config } from './config';
import { hashToken, newToken } from './crypto';
import { pool } from './db';
import { AppError } from './errors';

const SESSION_MS = 8 * 3600_000;
const secure = () => config().APP_ORIGIN.startsWith('https://');
const cookieName = () => (secure() ? '__Host-qi_session' : 'qi_session');
const cookieOpts = () => ({ httpOnly: true, secure: secure(), sameSite: 'strict' as const, path: '/' });

export async function createChallenge(address: string) {
  const a = getAddress(address), nonce = newToken().replace(/[^a-zA-Z0-9]/g, '').slice(0, 24), now = new Date();
  const expires = new Date(now.getTime() + 5 * 60_000);
  const message = createSiweMessage({
    address: a, chainId: 56, domain: new URL(config().APP_ORIGIN).host, uri: config().APP_ORIGIN, version: '1', nonce,
    issuedAt: now, expirationTime: expires, statement: 'Sign in to QuietInvoice. This does not move funds.',
  });
  await pool().query('DELETE FROM nonces WHERE expires_at < now()');
  await pool().query('INSERT INTO nonces (nonce, address, message, expires_at) VALUES ($1,$2,$3,$4)', [nonce, a.toLowerCase(), message, expires]);
  return { nonce, message };
}

/** Verifies against the stored message, so the client cannot alter what was signed. Single use. */
export async function createSession(nonce: string, signature: string) {
  const { rows } = await pool().query('DELETE FROM nonces WHERE nonce = $1 AND expires_at > now() RETURNING address, message', [nonce]);
  const row = rows[0];
  const ok = row && (await verifyMessage({ address: row.address, message: row.message, signature: signature as Hex }).catch(() => false));
  if (!ok) throw new AppError(401, 'bad_signature', 'That signature could not be verified. Try signing in again.');
  const token = newToken(), expires = new Date(Date.now() + SESSION_MS);
  await pool().query('DELETE FROM sessions WHERE expires_at < now()');
  await pool().query('INSERT INTO sessions (token_hash, address, expires_at) VALUES ($1,$2,$3)', [hashToken(token), row.address, expires]);
  return { token, address: row.address as string, expires };
}
export async function addressForToken(token: string | undefined): Promise<string | null> {
  if (!token) return null;
  const { rows } = await pool().query('SELECT address FROM sessions WHERE token_hash = $1 AND expires_at > now()', [hashToken(token)]);
  return rows[0]?.address ?? null;
}
export async function setSessionCookie(token: string, expires: Date) {
  (await cookies()).set(cookieName(), token, { ...cookieOpts(), expires });
}
export const currentAddress = async () => addressForToken((await cookies()).get(cookieName())?.value);
export async function requireAddress(): Promise<string> {
  const a = await currentAddress();
  if (!a) throw new AppError(401, 'signed_out', 'Sign in with your wallet to continue');
  return a;
}
export async function endSession() {
  const jar = await cookies(), token = jar.get(cookieName())?.value;
  if (token) await pool().query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
  jar.set(cookieName(), '', { ...cookieOpts(), maxAge: 0 });
  jar.set(balanceCookie(), '', { ...cookieOpts(), maxAge: 0 });
}
/** Short-lived NEAR Intents session, kept only in the user's own browser. */
export const balanceCookie = () => (secure() ? '__Host-qi_balance' : 'qi_balance');
export const balanceCookieOpts = cookieOpts;

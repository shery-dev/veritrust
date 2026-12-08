/**
 * Accounts & sessions.
 *  - Passwords: scrypt (N=2^14, r=8, p=1) with a random 16-byte salt, compared in constant time.
 *  - Sessions: random 256-bit token in an httpOnly cookie; only SHA-256(token) is stored in the DB.
 */
import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { getDb, nowIso } from './db';
import { sha256Hex } from '../explain to sir/crypto';

export const SESSION_COOKIE = 'vs_session';
const SESSION_DAYS = 7;

export interface SessionUser { id: string; username: string; email?: string | null; name: string; role: string; initials: string; color: string }

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(expected, actual);
}

export async function startSession(userId: string) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  const db = await getDb();
  await db.run(
    'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)',
    [sha256Hex(token), userId, nowIso(), expires.toISOString()],
  );
  (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'lax', path: '/', expires });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    const db = await getDb();
    await db.run('DELETE FROM sessions WHERE token_hash = ?', [sha256Hex(token)]);
  }
  jar.delete(SESSION_COOKIE);
}

export async function currentUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = await getDb();
  const row = await db.get<SessionUser & { expires_at: string }>(
    `SELECT u.id, u.username, u.email, u.name, u.role, u.initials, u.color, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
    [sha256Hex(token)],
  );
  if (!row || new Date(row.expires_at) < new Date()) return null;
  const { expires_at: _e, ...user } = row;
  return user;
}

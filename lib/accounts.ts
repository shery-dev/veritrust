/**
 * Accounts: sign up, change / reset password (email OTP), delete account.
 * Not part of the document-security pipeline, so kept apart from documents.ts.
 */
import crypto from 'node:crypto';
import { hmacSha256Hex, randomId, safeEqualHex, type KeyAlgorithm } from '../explain to sir/crypto';
import { getDb, getHmacSecret, nowIso } from './db';
import { hashPassword, verifyPassword, type SessionUser } from './auth';
import { sendOtpEmail, type OtpPurpose } from './email';
import { AppError, createKey, findUserByEmail, findUserByUsername, getUser, logEvent, purgeDocStatements } from '../explain to sir/documents';

const COLORS = ['#10b981', '#0ea5e9', '#8b5cf6', '#f59e0b', '#ef4444', '#ec4899', '#14b8a6', '#6366f1'];
const BAD_EMAIL = 'Please enter a valid email address.';

function normalizeEmail(raw: string | null | undefined, required: boolean): string | null {
  const email = (raw ?? '').trim().toLowerCase();
  if (!email) { if (required) throw new AppError(BAD_EMAIL); return null; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) throw new AppError(BAD_EMAIL);
  return email;
}

function validateUsernameAndName(usernameRaw: string, nameRaw: string) {
  const username = (usernameRaw ?? '').trim().toLowerCase();
  const name = (nameRaw ?? '').trim();
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw new AppError('Username must be 3–32 characters: letters, numbers, dot, dash or underscore.');
  if (name.length < 2 || name.length > 60) throw new AppError('Please enter a full name (2–60 characters).');
  return { username, name };
}

function checkPasswordLength(pw: string, label = 'Password') {
  if ((pw ?? '').length < 6) throw new AppError(`${label} must be at least 6 characters.`);
}

async function assertAvailable(username: string, email: string | null) {
  if (await findUserByUsername(username)) throw new AppError(`The username "${username}" is already taken.`, 409);
  if (email && (await findUserByEmail(email))) throw new AppError(`An account with "${email}" already exists.`, 409);
}

async function insertUserAccount(input: {
  username: string; name: string; role?: string; email?: string | null; passwordHash: string;
  keyAlgorithm?: KeyAlgorithm; createdBy?: string | null; createdAt?: string;
}) {
  const { username, name } = validateUsernameAndName(input.username, input.name);
  const email = normalizeEmail(input.email, false);
  await assertAvailable(username, email);
  const initials = name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
  const db = await getDb();
  const count = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM users'))?.n ?? 0;
  const createdAt = input.createdAt ?? nowIso();
  await db.run(
    'INSERT INTO users (id,username,email,name,role,initials,color,password_hash,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    [username, username, email, name, (input.role ?? '').trim() || 'Member', initials, COLORS[count % COLORS.length], input.passwordHash, input.createdBy ?? null, createdAt],
  );
  // Every new account gets its own keypair straight away.
  await createKey(username, input.keyAlgorithm ?? 'ECC-P256', { createdAt, silent: true });
  if (input.createdBy !== undefined) {
    await logEvent(null, 'account', input.createdBy && input.createdBy !== username
      ? `${(await getUser(input.createdBy)).name} created an account for ${name} (@${username})`
      : `${name} (@${username}) signed up`);
  }
  return getUser(username);
}

export async function createAccount(input: { username: string; name: string; role?: string; email?: string | null; password: string; keyAlgorithm?: KeyAlgorithm; createdBy?: string | null; createdAt?: string }) {
  checkPasswordLength(input.password);
  return insertUserAccount({ ...input, passwordHash: hashPassword(input.password) });
}

/** Save a new password hash and log the user out everywhere. */
async function setPassword(userId: string, newPassword: string) {
  await (await getDb()).batch([
    { sql: 'UPDATE users SET password_hash = ? WHERE id = ?', params: [hashPassword(newPassword), userId] },
    { sql: 'DELETE FROM sessions WHERE user_id = ?', params: [userId] },
  ], true);
}

async function checkCurrentPassword(me: SessionUser, password: string) {
  const user = await getUser(me.id);
  if (!verifyPassword(password ?? '', user.password_hash)) throw new AppError('Current password is incorrect.', 401);
  return user;
}

export async function changePassword(me: SessionUser, oldPassword: string, newPassword: string) {
  const user = await checkCurrentPassword(me, oldPassword);
  checkPasswordLength(newPassword, 'New password');
  if (newPassword === oldPassword) throw new AppError('New password must be different from your current password.');
  await setPassword(user.id, newPassword);
  await logEvent(null, 'account', `${user.name} changed their password`);
  return { ok: true };
}

/** Permanently delete the logged-in user's account, keys, sessions, and sent documents. */
export async function deleteAccount(me: SessionUser, password: string) {
  const user = await checkCurrentPassword(me, password);
  const db = await getDb();
  const sentIds = (await db.all<{ id: string }>('SELECT id FROM documents WHERE issuer_id = ?', [user.id])).map((d) => d.id);
  await db.batch([
    ...(sentIds.length > 0 ? purgeDocStatements(sentIds) : []),
    ...(user.email ? [{ sql: 'DELETE FROM email_otps WHERE email = ?', params: [user.email.toLowerCase()] }] : []),
    { sql: 'DELETE FROM sessions WHERE user_id = ?', params: [user.id] },
    { sql: 'DELETE FROM keys WHERE user_id = ?', params: [user.id] },
    { sql: 'DELETE FROM users WHERE id = ?', params: [user.id] },
  ], true);
  return { ok: true, deletedDocuments: sentIds.length };
}

/* ---------- Email OTP (6-digit code, 10 minutes, 5 tries; only its HMAC is stored) ---------- */

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const otpDigest = (purpose: OtpPurpose, email: string, otp: string) => hmacSha256Hex(getHmacSecret(), `${purpose}:${email}:${otp.trim()}`);

async function storeAndSendOtp(purpose: OtpPurpose, email: string, name: string, payloadJson: string | null) {
  const otp = String(crypto.randomInt(100000, 1000000));
  const now = nowIso();
  await sendOtpEmail(email, name, otp, purpose);
  await (await getDb()).batch([
    { sql: 'DELETE FROM email_otps WHERE expires_at < ?', params: [now] },
    { sql: 'DELETE FROM email_otps WHERE email = ? AND purpose = ?', params: [email, purpose] },
    {
      sql: 'INSERT INTO email_otps (id,email,purpose,otp_hash,payload_json,attempts,expires_at,created_at) VALUES (?,?,?,?,?,?,?,?)',
      params: [randomId('OTP', 6), email, purpose, otpDigest(purpose, email, otp), payloadJson, 0, new Date(Date.now() + OTP_TTL_MS).toISOString(), now],
    },
  ], true);
}

async function verifyAndConsumeOtp(purpose: OtpPurpose, email: string, otpRaw: string) {
  const otp = (otpRaw ?? '').trim();
  if (!/^\d{6}$/.test(otp)) throw new AppError('Please enter the 6-digit verification code.', 400);
  const db = await getDb();
  const now = nowIso();
  await db.run('DELETE FROM email_otps WHERE expires_at < ?', [now]);
  const row = await db.get<{ id: string; otp_hash: string; payload_json: string | null; attempts: number; expires_at: string }>(
    'SELECT id, otp_hash, payload_json, attempts, expires_at FROM email_otps WHERE email = ? AND purpose = ? ORDER BY created_at DESC LIMIT 1',
    [email, purpose],
  );
  if (!row || row.expires_at < now) throw new AppError('Verification code expired or not found. Please request a new code.', 400);
  if (!safeEqualHex(row.otp_hash, otpDigest(purpose, email, otp))) {
    const next = row.attempts + 1;
    if (next >= OTP_MAX_ATTEMPTS) {
      await db.run('DELETE FROM email_otps WHERE id = ?', [row.id]);
      throw new AppError('Too many wrong attempts. Please request a new verification code.', 429);
    }
    await db.run('UPDATE email_otps SET attempts = ? WHERE id = ?', [next, row.id]);
    throw new AppError('Invalid verification code.', 401);
  }
  await db.run('DELETE FROM email_otps WHERE id = ?', [row.id]);
  return row.payload_json;
}

export async function requestSignupOtp(input: { username: string; name: string; role?: string; email: string; password: string; keyAlgorithm?: KeyAlgorithm }) {
  const { username, name } = validateUsernameAndName(input.username, input.name);
  const email = normalizeEmail(input.email, true)!;
  checkPasswordLength(input.password);
  const keyAlgorithm = input.keyAlgorithm ?? 'ECC-P256';
  if (keyAlgorithm !== 'ECC-P256' && keyAlgorithm !== 'RSA-2048') throw new AppError('Algorithm must be ECC-P256 or RSA-2048');
  await assertAvailable(username, email);
  const payload = { username, name, role: (input.role ?? '').trim() || 'Member', email, passwordHash: hashPassword(input.password), keyAlgorithm };
  await storeAndSendOtp('signup', email, name, JSON.stringify(payload));
  return { ok: true, email };
}

export async function verifySignupOtp(emailRaw: string, otpRaw: string) {
  const payloadJson = await verifyAndConsumeOtp('signup', normalizeEmail(emailRaw, true)!, otpRaw);
  if (!payloadJson) throw new AppError('Signup request data missing. Please start again.', 400);
  return insertUserAccount({ ...JSON.parse(payloadJson), createdBy: null });
}

export async function requestPasswordResetOtp(emailRaw: string) {
  const email = normalizeEmail(emailRaw, true)!;
  const user = await findUserByEmail(email);
  if (user) await storeAndSendOtp('reset', email, user.name, null);
  return { ok: true, message: 'If an account with that email exists, a 6-digit verification code has been sent.' };
}

export async function resetPasswordWithOtp(emailRaw: string, otpRaw: string, newPassword: string) {
  const email = normalizeEmail(emailRaw, true)!;
  checkPasswordLength(newPassword, 'New password');
  await verifyAndConsumeOtp('reset', email, otpRaw);
  const user = await findUserByEmail(email);
  if (!user) throw new AppError('Account not found.', 404);
  await setPassword(user.id, newPassword);
  await logEvent(null, 'account', `${user.name} reset their password via email verification`);
  return { ok: true };
}

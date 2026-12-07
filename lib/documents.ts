/**
 * VeriSeal document service.
 *
 * Issue:   canonicalise -> [AES-256-GCM + key wrap for recipient & sender] -> Word-file seal -> SHA-256 -> sign -> HMAC -> snapshot
 * Verify:  rebuild canonical from the live row, recompute hash / signature / HMAC, diff against the last intact snapshot
 * Recover: re-verify a snapshot, then write it back
 */
import {
  aesGcmDecrypt, aesGcmEncrypt, canonicalize, DecryptionError, fingerprint, generateKeyPair, hmacSha256Hex,
  KeyAlgorithm, KeyWrap, KeyWrapAlgorithm, randomId, safeEqualHex, sha256Hex, signatureAlgorithmFor, signPayload,
  unwrapKey, verifyPayload, wrapKey,
} from './crypto';
import { getDb, getHmacSecret, nowIso, SNAPSHOTS_DELETE_TRIGGER_SQL } from './db';
import { buildFormDocx, DOCX_MIME, formParagraphs, sealUploadedDocx, uploadedParagraphs, type FormFields, type SealInfo } from './docx';
import { AppError } from './errors';
import { hashPassword, verifyPassword, type SessionUser } from './auth';
import { sendOtpEmail, type OtpPurpose } from './email';
import crypto from 'node:crypto';

export { AppError };

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export const DOC_TYPES = ['Invoice', 'Certificate', 'Agreement', 'Word document'] as const;
export type DocType = (typeof DOC_TYPES)[number];
export type DocMode = 'public' | 'confidential';

export interface UserRow {
  id: string; username: string; email?: string | null; name: string; role: string; initials: string; color: string;
  password_hash: string; created_by: string | null; created_at: string;
}
export interface KeyRow {
  id: string; user_id: string; algorithm: KeyAlgorithm; public_pem: string; private_pem: string;
  fingerprint: string; active: number; created_at: string;
}
export interface DocRow {
  id: string; version: number; doc_type: string; title: string;
  issuer_id: string; issuer_name: string; recipient_id: string; recipient_name: string;
  issued_at: string; mode: DocMode;
  currency: string | null; amount: string | null; content: string | null;
  attachment_name: string | null; attachment_mime: string | null; attachment_b64: string | null;
  enc_ciphertext: string | null; enc_iv: string | null; enc_tag: string | null; enc_wrapped_key: string | null;
  enc_key_wrap: string | null; enc_ephemeral_pub: string | null; enc_recipient_key_id: string | null; enc_recipient_fp: string | null;
  enc_sender_wrapped_key: string | null; enc_sender_key_wrap: string | null; enc_sender_ephemeral_pub: string | null;
  enc_sender_key_id: string | null; enc_sender_fp: string | null;
  file_salt: string | null; file_units: string | null; file_digest: string | null; file_sig: string | null;
  sha256: string; signature: string; sig_alg: string; signer_key_id: string; signer_fp: string; hmac: string;
  created_at: string; updated_at: string;
}
export interface SnapshotRow {
  id: number; doc_id: string; version: number; canonical: string; row_json: string; sha256: string;
  signature: string; sig_alg: string; signer_key_id: string; signer_fp: string; hmac: string; note: string | null; created_at: string;
}

export interface IssueInput {
  recipientId: string;
  docType: DocType;
  title: string;
  currency?: string;
  amount?: string;
  content?: string;
  attachment?: { name: string; mime: string; b64: string } | null;
  mode: DocMode;
}

/** Plaintext body of a document (decrypted if needed). */
export interface PlainBody { currency: string | null; amount: string | null; content: string | null; attachment: { name: string; mime: string; b64: string } | null }

const DOC_COLUMNS: (keyof DocRow)[] = [
  'id', 'version', 'doc_type', 'title', 'issuer_id', 'issuer_name', 'recipient_id', 'recipient_name', 'issued_at', 'mode',
  'currency', 'amount', 'content', 'attachment_name', 'attachment_mime', 'attachment_b64',
  'enc_ciphertext', 'enc_iv', 'enc_tag', 'enc_wrapped_key', 'enc_key_wrap', 'enc_ephemeral_pub', 'enc_recipient_key_id', 'enc_recipient_fp',
  'enc_sender_wrapped_key', 'enc_sender_key_wrap', 'enc_sender_ephemeral_pub', 'enc_sender_key_id', 'enc_sender_fp',
  'file_salt', 'file_units', 'file_digest', 'file_sig',
  'sha256', 'signature', 'sig_alg', 'signer_key_id', 'signer_fp', 'hmac', 'created_at', 'updated_at',
];

export const FIELD_LABELS: Partial<Record<keyof DocRow, string>> = {
  version: 'Version', doc_type: 'Document type', title: 'Title', issuer_id: 'Issuer ID', issuer_name: 'Sender',
  recipient_id: 'Recipient ID', recipient_name: 'Recipient', issued_at: 'Date', mode: 'Mode',
  currency: 'Currency', amount: 'Amount', content: 'Details', attachment_name: 'File name',
  attachment_mime: 'File type', attachment_b64: 'Attached file',
  enc_ciphertext: 'Encrypted data', enc_iv: 'Encryption nonce', enc_tag: 'Encryption tag',
  enc_wrapped_key: 'Recipient key copy', enc_key_wrap: 'Key-wrap algorithm', enc_ephemeral_pub: 'ECIES ephemeral key',
  enc_recipient_key_id: 'Recipient key ID', enc_recipient_fp: 'Recipient key fingerprint',
  enc_sender_wrapped_key: 'Sender key copy', enc_sender_key_wrap: 'Sender key-wrap algorithm', enc_sender_ephemeral_pub: 'Sender ECIES key',
  enc_sender_key_id: 'Sender key ID', enc_sender_fp: 'Sender key fingerprint',
  file_salt: 'Word protection salt', file_units: 'Word protection fingerprints', file_digest: 'Word protection ID', file_sig: 'Word protection signature',
  sha256: 'Stored SHA-256 digest', signature: 'Digital signature', sig_alg: 'Signature algorithm',
  signer_key_id: 'Signer key ID', signer_fp: 'Signer key fingerprint', hmac: 'HMAC-SHA256 tag',
};
const CRYPTO_COLUMNS = new Set<keyof DocRow>(['sha256', 'signature', 'sig_alg', 'signer_key_id', 'signer_fp', 'hmac', 'file_sig', 'file_digest', 'file_units', 'file_salt']);

/* ------------------------------------------------------------------ */
/* Users, accounts & Key Vault                                         */
/* ------------------------------------------------------------------ */

const COLORS = ['#10b981', '#0ea5e9', '#8b5cf6', '#f59e0b', '#ef4444', '#ec4899', '#14b8a6', '#6366f1'];

export function publicUser(u: UserRow | SessionUser) {
  return { id: u.id, username: u.username, email: u.email ?? null, name: u.name, role: u.role, initials: u.initials, color: u.color };
}
export async function listUsers(): Promise<UserRow[]> {
  return (await getDb()).all<UserRow>('SELECT * FROM users ORDER BY created_at, name');
}
export async function getUser(id: string): Promise<UserRow> {
  const u = await (await getDb()).get<UserRow>('SELECT * FROM users WHERE id = ?', [id]);
  if (!u) throw new AppError(`Unknown user "${id}"`, 404);
  return u;
}
export async function findUserByUsername(username: string): Promise<UserRow | undefined> {
  return (await getDb()).get<UserRow>('SELECT * FROM users WHERE username = ?', [username.trim().toLowerCase()]);
}
export async function findUserByEmail(email: string): Promise<UserRow | undefined> {
  return (await getDb()).get<UserRow>('SELECT * FROM users WHERE LOWER(email) = ?', [email.trim().toLowerCase()]);
}
export async function getKey(id: string | null | undefined): Promise<KeyRow | undefined> {
  if (!id) return undefined;
  return (await getDb()).get<KeyRow>('SELECT * FROM keys WHERE id = ?', [id]);
}
export async function activeKeyFor(userId: string): Promise<KeyRow> {
  const k = await (await getDb()).get<KeyRow>('SELECT * FROM keys WHERE user_id = ? AND active = 1 ORDER BY created_at DESC LIMIT 1', [userId]);
  if (!k) throw new AppError(`User "${userId}" has no active keypair.`);
  return k;
}
export async function keysOf(userId: string): Promise<KeyRow[]> {
  return (await getDb()).all<KeyRow>('SELECT * FROM keys WHERE user_id = ? ORDER BY created_at DESC', [userId]);
}

function normalizeEmail(raw: string | null | undefined, required: boolean): string | null {
  const email = (raw ?? '').trim().toLowerCase();
  if (!email) {
    if (required) throw new AppError('Please enter a valid email address.');
    return null;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) {
    throw new AppError('Please enter a valid email address.');
  }
  return email;
}

function validateUsernameAndName(usernameRaw: string, nameRaw: string) {
  const username = (usernameRaw ?? '').trim().toLowerCase();
  const name = (nameRaw ?? '').trim();
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw new AppError('Username must be 3–32 characters: letters, numbers, dot, dash or underscore.');
  if (name.length < 2 || name.length > 60) throw new AppError('Please enter a full name (2–60 characters).');
  return { username, name };
}

async function insertUserAccount(input: {
  username: string; name: string; role?: string; email?: string | null; passwordHash: string;
  keyAlgorithm?: KeyAlgorithm; createdBy?: string | null; createdAt?: string;
}) {
  const { username, name } = validateUsernameAndName(input.username, input.name);
  const email = normalizeEmail(input.email, false);
  if (await findUserByUsername(username)) throw new AppError(`The username "${username}" is already taken.`, 409);
  if (email && (await findUserByEmail(email))) throw new AppError(`An account with "${email}" already exists.`, 409);
  const initials = name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
  const db = await getDb();
  const count = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM users'))?.n ?? 0;
  const createdAt = input.createdAt ?? nowIso();
  await db.run(
    'INSERT INTO users (id,username,email,name,role,initials,color,password_hash,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    [username, username, email, name, (input.role ?? '').trim() || 'Member', initials, COLORS[count % COLORS.length], input.passwordHash, input.createdBy ?? null, createdAt],
  );
  await createKey(username, input.keyAlgorithm ?? 'ECC-P256', { createdAt, silent: true });
  if (input.createdBy !== undefined) {
    await logEvent(null, 'account', input.createdBy && input.createdBy !== username
      ? `${(await getUser(input.createdBy)).name} created an account for ${name} (@${username})`
      : `${name} (@${username}) signed up`);
  }
  return getUser(username);
}

export async function createAccount(input: { username: string; name: string; role?: string; email?: string | null; password: string; keyAlgorithm?: KeyAlgorithm; createdBy?: string | null; createdAt?: string }) {
  if ((input.password ?? '').length < 6) throw new AppError('Password must be at least 6 characters.');
  return insertUserAccount({ ...input, passwordHash: hashPassword(input.password) });
}

export async function createKey(userId: string, algorithm: KeyAlgorithm, opts: { createdAt?: string; silent?: boolean } = {}): Promise<KeyRow> {
  if (algorithm !== 'ECC-P256' && algorithm !== 'RSA-2048') throw new AppError('Algorithm must be ECC-P256 or RSA-2048');
  const user = await getUser(userId);
  const { publicPem, privatePem } = generateKeyPair(algorithm);
  const row: KeyRow = {
    id: randomId('KEY', 3), user_id: userId, algorithm, public_pem: publicPem, private_pem: privatePem,
    fingerprint: fingerprint(publicPem), active: 1, created_at: opts.createdAt ?? nowIso(),
  };
  const db = await getDb();
  // Old keys stop being used for NEW signatures but are kept, so older documents still verify and decrypt.
  await db.batch([
    { sql: 'UPDATE keys SET active = 0 WHERE user_id = ?', params: [userId] },
    {
      sql: `INSERT INTO keys (id,user_id,algorithm,public_pem,private_pem,fingerprint,active,created_at)
            VALUES (@id,@user_id,@algorithm,@public_pem,@private_pem,@fingerprint,@active,@created_at)`,
      params: { ...row },
    },
  ], true);
  if (!opts.silent) await logEvent(null, 'keygen', `${user.name} generated a new ${algorithm} keypair (${row.id})`, { fingerprint: row.fingerprint });
  return row;
}

export function publicKeyView(k: KeyRow) {
  return {
    id: k.id, userId: k.user_id, algorithm: k.algorithm, signatureAlgorithm: signatureAlgorithmFor(k.algorithm),
    keyWrap: k.algorithm === 'RSA-2048' ? 'RSA-OAEP-SHA256' : 'ECIES-P256-HKDF-SHA256-AES256GCM',
    publicPem: k.public_pem, fingerprint: k.fingerprint, active: !!k.active, createdAt: k.created_at,
  };
}

/* ------------------------------------------------------------------ */
/* Canonical payload                                                   */
/* ------------------------------------------------------------------ */

function metadataOf(row: DocRow) {
  return {
    docId: row.id, version: Number(row.version), type: row.doc_type, title: row.title,
    issuer: { id: row.issuer_id, name: row.issuer_name }, recipient: { id: row.recipient_id, name: row.recipient_name },
    issuedAt: row.issued_at, mode: row.mode,
  };
}
/** Public metadata, bound into AES-GCM as Additional Authenticated Data. */
export function aadOf(row: DocRow): Buffer {
  return Buffer.from(canonicalize(metadataOf(row)), 'utf8');
}

function attachmentDescriptor(name: string | null, mime: string | null, b64: string | null) {
  if (!name || b64 == null) return null;
  const bytes = Buffer.from(b64, 'base64');
  return { name, mime: mime || 'application/octet-stream', size: bytes.length, sha256: sha256Hex(bytes) };
}

/** The exact string that is hashed (SHA-256), signed (ECDSA / RSA-PSS) and MAC'd (HMAC). */
export function canonicalFromRow(row: DocRow): string {
  const base = { ...metadataOf(row), wordSeal: row.file_digest ?? null };
  if (row.mode === 'confidential') {
    return canonicalize({
      ...base,
      encryption: {
        scheme: 'AES-256-GCM', iv: row.enc_iv, tag: row.enc_tag, ciphertext: row.enc_ciphertext,
        recipientCopy: { keyWrap: row.enc_key_wrap, wrappedKey: row.enc_wrapped_key, ephemeralPublicKey: row.enc_ephemeral_pub, keyId: row.enc_recipient_key_id, fingerprint: row.enc_recipient_fp },
        senderCopy: { keyWrap: row.enc_sender_key_wrap, wrappedKey: row.enc_sender_wrapped_key, ephemeralPublicKey: row.enc_sender_ephemeral_pub, keyId: row.enc_sender_key_id, fingerprint: row.enc_sender_fp },
      },
    });
  }
  return canonicalize({
    ...base,
    body: { currency: row.currency, amount: row.amount, content: row.content, attachment: attachmentDescriptor(row.attachment_name, row.attachment_mime, row.attachment_b64) },
  });
}

function wrapsOf(row: DocRow): { recipient: KeyWrap; sender: KeyWrap | null } {
  return {
    recipient: { keyWrap: row.enc_key_wrap as KeyWrapAlgorithm, wrappedKey: row.enc_wrapped_key ?? '', ephemeralPublicKey: row.enc_ephemeral_pub, keyId: row.enc_recipient_key_id ?? '', keyFingerprint: row.enc_recipient_fp ?? '' },
    sender: row.enc_sender_wrapped_key
      ? { keyWrap: row.enc_sender_key_wrap as KeyWrapAlgorithm, wrappedKey: row.enc_sender_wrapped_key, ephemeralPublicKey: row.enc_sender_ephemeral_pub, keyId: row.enc_sender_key_id ?? '', keyFingerprint: row.enc_sender_fp ?? '' }
      : null,
  };
}

/* ------------------------------------------------------------------ */
/* Word-file seal                                                      */
/* ------------------------------------------------------------------ */

/**
 * Each paragraph of the Word file gets a keyed fingerprint: HMAC-SHA256(server secret, salt || text).
 * The ordered list of (label, fingerprint) is signed by the issuer. On upload we recompute the list from
 * the file, check the signature, and diff the lists to show exactly which paragraphs changed - without
 * having to store the plaintext of confidential documents.
 */
export function paragraphFingerprint(salt: string, text: string): string {
  return hmacSha256Hex(getHmacSecret(), Buffer.concat([Buffer.from(salt, 'base64'), Buffer.from(text, 'utf8')]));
}

export function fileSealCanonical(p: { docId: string; version: number; issuerKeyId: string; salt: string; units: [string, string][] }): string {
  return canonicalize({ format: 'VeriSeal-DOCX/1', docId: p.docId, version: p.version, issuerKeyId: p.issuerKeyId, salt: p.salt, paragraphs: p.units });
}

export function formFieldsOf(row: DocRow, body: PlainBody): FormFields {
  return {
    type: row.doc_type, title: row.title, issuerName: row.issuer_name, recipientName: row.recipient_name, issuedAt: row.issued_at,
    currency: body.currency, amount: body.amount, content: body.content, docId: row.id, version: Number(row.version),
  };
}

/** Signed paragraphs (text + label) of the Word file for a given row. Async because uploaded .docx files must be unzipped. */
export async function wordParagraphsOf(row: DocRow, body: PlainBody): Promise<{ content: string[]; labels: string[] }> {
  if (row.doc_type === 'Word document') {
    if (!body.attachment) throw new AppError('This Word document has no file attached.');
    const content = await uploadedParagraphs(Buffer.from(body.attachment.b64, 'base64'));
    return { content, labels: content.map((_, i) => `Paragraph ${i + 1}`) };
  }
  return formParagraphs(formFieldsOf(row, body));
}

/* ------------------------------------------------------------------ */
/* Issue (create / amend)                                              */
/* ------------------------------------------------------------------ */

const MAX_ATTACHMENT = 5_000_000;

function validate(input: IssueInput) {
  if (!input.title?.trim()) throw new AppError('Please give the document a title.');
  if (!DOC_TYPES.includes(input.docType)) throw new AppError('Invalid document type');
  if (!['public', 'confidential'].includes(input.mode)) throw new AppError('Invalid mode');
  if (input.title.length > 200 || (input.content ?? '').length > 50_000) throw new AppError('Title or content is too long.');
  if (input.attachment && Buffer.from(input.attachment.b64, 'base64').length > MAX_ATTACHMENT) throw new AppError('Files must be at most 5 MB.');
  if (input.docType === 'Word document' && !input.attachment) throw new AppError('Please choose a Word (.docx) file to protect.');
}

/**
 * Seal a document. For "Word document" the caller passes the paragraphs of the uploaded file
 * (`wordParagraphs`), because reading a .docx is asynchronous.
 */
export async function issueDocument(
  issuerId: string,
  input: IssueInput,
  opts: { persist: boolean; docId?: string; version?: number; issuedAt?: string; note?: string; silent?: boolean; wordParagraphs?: string[] },
) {
  validate(input);
  const issuer = await getUser(issuerId);
  const recipient = await getUser(input.recipientId);
  if (issuer.id === recipient.id) throw new AppError('Please choose someone else as the recipient.');
  const signerKey = await activeKeyFor(issuer.id);
  const att = input.attachment ?? null;
  const isWord = input.docType === 'Word document';
  const body: PlainBody = {
    currency: isWord ? null : input.currency?.trim() || null,
    amount: isWord ? null : input.amount?.trim() || null,
    content: isWord ? (opts.wordParagraphs ?? []).join('\n') : input.content ?? '',
    attachment: att,
  };

  const row: DocRow = {
    id: opts.docId ?? randomId('VS'), version: opts.version ?? 1, doc_type: input.docType, title: input.title.trim(),
    issuer_id: issuer.id, issuer_name: issuer.name, recipient_id: recipient.id, recipient_name: recipient.name,
    issued_at: opts.issuedAt ?? nowIso(), mode: input.mode,
    currency: null, amount: null, content: null, attachment_name: null, attachment_mime: null, attachment_b64: null,
    enc_ciphertext: null, enc_iv: null, enc_tag: null, enc_wrapped_key: null, enc_key_wrap: null, enc_ephemeral_pub: null,
    enc_recipient_key_id: null, enc_recipient_fp: null,
    enc_sender_wrapped_key: null, enc_sender_key_wrap: null, enc_sender_ephemeral_pub: null, enc_sender_key_id: null, enc_sender_fp: null,
    file_salt: null, file_units: null, file_digest: null, file_sig: null,
    sha256: '', signature: '', sig_alg: '', signer_key_id: '', signer_fp: '', hmac: '',
    created_at: nowIso(), updated_at: nowIso(),
  };

  // ---- 1. Word-file seal: keyed fingerprint of every paragraph, signed by the issuer ----
  const paragraphs = isWord
    ? { content: opts.wordParagraphs ?? [], labels: (opts.wordParagraphs ?? []).map((_, i) => `Paragraph ${i + 1}`) }
    : formParagraphs(formFieldsOf(row, body));
  if (paragraphs.content.length === 0) throw new AppError('The Word file has no text to seal.');
  const salt = crypto.randomBytes(16).toString('base64');
  const units = paragraphs.content.map((t, i) => [paragraphs.labels[i], paragraphFingerprint(salt, t)] as [string, string]);
  const sealCanonical = fileSealCanonical({ docId: row.id, version: row.version, issuerKeyId: signerKey.id, salt, units });
  row.file_salt = salt;
  row.file_units = JSON.stringify(units);
  row.file_digest = sha256Hex(sealCanonical);
  row.file_sig = signPayload(signerKey.private_pem, signerKey.algorithm, sealCanonical);

  // ---- 2. Body: plaintext (public) or AES-256-GCM encrypted, key wrapped for recipient AND sender ----
  let aesKeyHex: string | null = null;
  let recipientKeyId: string | null = null;
  if (input.mode === 'public') {
    row.currency = body.currency; row.amount = body.amount; row.content = body.content;
    if (att) { row.attachment_name = att.name; row.attachment_mime = att.mime; row.attachment_b64 = att.b64; }
  } else {
    const recipientKey = await activeKeyFor(recipient.id);
    recipientKeyId = recipientKey.id;
    const plaintext = canonicalize({ ...body, attachment: att ? { ...attachmentDescriptor(att.name, att.mime, att.b64)!, data: att.b64 } : null });
    const enc = aesGcmEncrypt(Buffer.from(plaintext, 'utf8'), aadOf(row));
    aesKeyHex = enc.key.toString('hex');
    const toRecipient = wrapKey(enc.key, { keyId: recipientKey.id, publicPem: recipientKey.public_pem, algorithm: recipientKey.algorithm, fingerprint: recipientKey.fingerprint });
    const toSender = wrapKey(enc.key, { keyId: signerKey.id, publicPem: signerKey.public_pem, algorithm: signerKey.algorithm, fingerprint: signerKey.fingerprint });
    row.enc_ciphertext = enc.ciphertext; row.enc_iv = enc.iv; row.enc_tag = enc.tag;
    row.enc_wrapped_key = toRecipient.wrappedKey; row.enc_key_wrap = toRecipient.keyWrap; row.enc_ephemeral_pub = toRecipient.ephemeralPublicKey;
    row.enc_recipient_key_id = toRecipient.keyId; row.enc_recipient_fp = toRecipient.keyFingerprint;
    row.enc_sender_wrapped_key = toSender.wrappedKey; row.enc_sender_key_wrap = toSender.keyWrap; row.enc_sender_ephemeral_pub = toSender.ephemeralPublicKey;
    row.enc_sender_key_id = toSender.keyId; row.enc_sender_fp = toSender.keyFingerprint;
  }

  // ---- 3. Canonicalise -> SHA-256 -> sign -> HMAC ----
  const canonical = canonicalFromRow(row);
  row.sha256 = sha256Hex(canonical);
  row.signature = signPayload(signerKey.private_pem, signerKey.algorithm, canonical);
  row.sig_alg = signatureAlgorithmFor(signerKey.algorithm);
  row.signer_key_id = signerKey.id;
  row.signer_fp = signerKey.fingerprint;
  row.hmac = hmacSha256Hex(getHmacSecret(), canonical);

  if (opts.persist) {
    const db = await getDb();
    await db.batch([
      writeRowQuery(row, true),
      {
        sql: `INSERT INTO snapshots (doc_id,version,canonical,row_json,sha256,signature,sig_alg,signer_key_id,signer_fp,hmac,note,created_at)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        params: [
          row.id, row.version, canonical, JSON.stringify(row), row.sha256, row.signature, row.sig_alg,
          row.signer_key_id, row.signer_fp, row.hmac, opts.note ?? (row.version === 1 ? 'Original protected document' : 'Official update'), nowIso(),
        ],
      },
    ], true);
    if (!opts.silent) {
      await logEvent(row.id, row.version === 1 ? 'create' : 'amend',
        `${issuer.name} ${row.version === 1 ? 'protected' : 'updated'} version ${row.version} for ${recipient.name}${row.mode === 'confidential' ? ' (private)' : ''}`,
        { sha256: row.sha256 });
    }
  }

  return {
    docId: row.id, version: row.version, mode: row.mode, canonical, sha256: row.sha256,
    signature: row.signature, signatureBytes: Buffer.from(row.signature, 'base64').length, sigAlg: row.sig_alg,
    signer: { name: issuer.name, keyId: signerKey.id, algorithm: signerKey.algorithm, fingerprint: signerKey.fingerprint },
    hmac: row.hmac,
    wordSeal: { sealId: row.file_digest!.slice(0, 16).toUpperCase(), paragraphs: units.length },
    encryption: row.mode === 'confidential'
      ? {
          aesKeyHex, iv: row.enc_iv, tag: row.enc_tag, ciphertextPreview: preview(row.enc_ciphertext, 160),
          ciphertextBytes: Buffer.from(row.enc_ciphertext ?? '', 'base64').length,
          wrappedKey: row.enc_wrapped_key, keyWrap: row.enc_key_wrap, senderKeyWrap: row.enc_sender_key_wrap, recipientKeyId,
        }
      : null,
  };
}

function writeRowQuery(row: DocRow, insert: boolean) {
  if (insert) {
    const updates = DOC_COLUMNS.filter((c) => c !== 'id' && c !== 'created_at').map((c) => `${c} = excluded.${c}`).join(', ');
    return {
      sql: `INSERT INTO documents (${DOC_COLUMNS.join(',')}) VALUES (${DOC_COLUMNS.map((c) => '@' + c).join(',')})
            ON CONFLICT(id) DO UPDATE SET ${updates}`,
      params: { ...row },
    };
  }
  const sets = DOC_COLUMNS.filter((c) => c !== 'id').map((c) => `${c} = @${c}`).join(', ');
  return { sql: `UPDATE documents SET ${sets} WHERE id = @id`, params: { ...row } };
}

async function writeRow(row: DocRow, insert: boolean) {
  const q = writeRowQuery(row, insert);
  await (await getDb()).run(q.sql, q.params);
}

/* ------------------------------------------------------------------ */
/* Verification of the stored record                                   */
/* ------------------------------------------------------------------ */

export async function getRow(id: string): Promise<DocRow> {
  const row = await (await getDb()).get<DocRow>('SELECT * FROM documents WHERE id = ?', [id]);
  if (!row) throw new AppError(`Document "${id}" was not found.`, 404);
  return row;
}

export async function checkSignature(canonical: string, signature: string, sigAlg: string, keyId: string, embeddedFp: string) {
  const key = await getKey(keyId);
  const user = key ? await (await getDb()).get<UserRow>('SELECT * FROM users WHERE id = ?', [key.user_id]) : undefined;
  const valid = key ? verifyPayload(key.public_pem, key.algorithm, canonical, signature) : false;
  const expectedAlg = key ? signatureAlgorithmFor(key.algorithm) : null;
  return {
    valid, algorithm: sigAlg, algorithmMatch: expectedAlg === sigAlg, keyId, keyFound: !!key,
    keyAlgorithm: key?.algorithm ?? null, signerName: user?.name ?? 'Unknown signer', signerRole: user?.role ?? null,
    registeredFingerprint: key?.fingerprint ?? null, embeddedFingerprint: embeddedFp,
    fingerprintMatch: !!key && key.fingerprint === embeddedFp, publicPem: key?.public_pem ?? null,
    signatureB64: signature, signatureBytes: Buffer.from(signature || '', 'base64').length,
  };
}

async function wordSealValid(row: DocRow): Promise<boolean> {
  if (!row.file_units || !row.file_salt || !row.file_sig) return false;
  try {
    const canonical = fileSealCanonical({ docId: row.id, version: Number(row.version), issuerKeyId: row.signer_key_id, salt: row.file_salt, units: JSON.parse(row.file_units) });
    const key = await getKey(row.signer_key_id);
    return !!key && safeEqualHex(sha256Hex(canonical), row.file_digest) && verifyPayload(key.public_pem, key.algorithm, canonical, row.file_sig);
  } catch { return false; }
}

export async function verifySnapshotRow(s: SnapshotRow) {
  const recomputed = sha256Hex(s.canonical);
  let rowConsistent = false;
  let wordSealOk = false;
  try {
    const r = JSON.parse(s.row_json) as DocRow;
    rowConsistent = canonicalFromRow(r) === s.canonical && r.version === s.version && r.id === s.doc_id;
    wordSealOk = await wordSealValid(r);
  } catch { /* corrupt */ }
  const sig = await checkSignature(s.canonical, s.signature, s.sig_alg, s.signer_key_id, s.signer_fp);
  const hmacRecomputed = hmacSha256Hex(getHmacSecret(), s.canonical);
  const hashMatch = safeEqualHex(recomputed, s.sha256);
  const hmacMatch = safeEqualHex(hmacRecomputed, s.hmac);
  return {
    hashMatch, recomputedHash: recomputed, storedHash: s.sha256,
    signatureValid: sig.valid, fingerprintMatch: sig.fingerprintMatch, signerName: sig.signerName, sigAlg: s.sig_alg,
    hmacMatch, rowConsistent, wordSealOk,
    valid: hashMatch && sig.valid && sig.fingerprintMatch && sig.algorithmMatch && hmacMatch && rowConsistent && wordSealOk,
  };
}

function shorten(v: unknown): string {
  if (v === null || v === undefined) return '(empty)';
  const s = String(v);
  return s.length > 72 ? s.slice(0, 34) + ' … ' + s.slice(-30) : s;
}

function firstDiffByte(a: string, b: string): number | null {
  try {
    const ba = Buffer.from(a, 'base64'); const bb = Buffer.from(b, 'base64');
    for (let i = 0; i < Math.max(ba.length, bb.length); i++) if (ba[i] !== bb[i]) return i;
  } catch { /* not base64 */ }
  return null;
}

export async function getSnapshots(id: string): Promise<SnapshotRow[]> {
  return (await getDb()).all<SnapshotRow>('SELECT * FROM snapshots WHERE doc_id = ? ORDER BY version DESC', [id]);
}

export async function verifyDocument(id: string) {
  const row = await getRow(id);
  const canonical = canonicalFromRow(row);
  const recomputed = sha256Hex(canonical);
  const hashMatch = safeEqualHex(row.sha256, recomputed);
  const sig = await checkSignature(canonical, row.signature, row.sig_alg, row.signer_key_id, row.signer_fp);
  const hmacRecomputed = hmacSha256Hex(getHmacSecret(), canonical);
  const hmacMatch = safeEqualHex(row.hmac, hmacRecomputed);
  const wordOk = await wordSealValid(row);

  const snaps = await getSnapshots(id);
  const snapChecks = await Promise.all(snaps.map(async (s) => ({ s, ok: (await verifySnapshotRow(s)).valid })));
  const verifiedSnaps = snapChecks.filter((x) => x.ok).map((x) => x.s);
  const reference = verifiedSnaps.find((s) => s.version === Number(row.version)) ?? verifiedSnaps[0];
  const tamperedFields: { column: string; label: string; expected: string; actual: string; kind: 'data' | 'crypto'; byteOffset: number | null }[] = [];
  if (reference) {
    const ref = JSON.parse(reference.row_json) as DocRow;
    for (const col of DOC_COLUMNS) {
      if (col === 'created_at' || col === 'updated_at') continue;
      const a = ref[col] ?? null; const b = row[col] ?? null;
      if (String(a) !== String(b)) {
        tamperedFields.push({
          column: col, label: FIELD_LABELS[col] ?? col, expected: shorten(a), actual: shorten(b),
          kind: CRYPTO_COLUMNS.has(col) ? 'crypto' : 'data',
          byteOffset: col.startsWith('enc_') || col === 'attachment_b64' ? firstDiffByte(String(a ?? ''), String(b ?? '')) : null,
        });
      }
    }
  }

  const ok = hashMatch && sig.valid && sig.fingerprintMatch && sig.algorithmMatch && hmacMatch && wordOk;
  const reasons: string[] = [];
  if (!hashMatch) reasons.push('Stored SHA-256 digest ≠ digest recomputed from the current record (integrity violation).');
  if (!sig.keyFound) reasons.push(`Signer key ${row.signer_key_id} is not registered in the Key Vault.`);
  else if (!sig.valid) reasons.push(`The digital signature does not verify under ${sig.signerName}'s registered public key.`);
  if (sig.keyFound && !sig.fingerprintMatch) reasons.push('Signer fingerprint does not match the registered key (key substitution).');
  if (!hmacMatch) reasons.push('HMAC-SHA256 stamp mismatch — the record was changed outside VeriTrust.');
  if (!wordOk) reasons.push('The Word-file protection (paragraph fingerprints) is invalid.');

  return {
    docId: id,
    status: ok ? ('VERIFIED' as const) : ('TAMPERED' as const),
    verifiedAt: nowIso(),
    reasons,
    canonical,
    hash: { algorithm: 'SHA-256', stored: row.sha256, recomputed, match: hashMatch },
    signature: { ...sig },
    hmac: { algorithm: 'HMAC-SHA256', stored: row.hmac, recomputed: hmacRecomputed, match: hmacMatch },
    wordSeal: { valid: wordOk, sealId: row.file_digest?.slice(0, 16).toUpperCase() ?? null, paragraphs: row.file_units ? (JSON.parse(row.file_units) as unknown[]).length : 0 },
    tamperedFields,
    referenceVersion: reference?.version ?? null,
    lastVerifiedSnapshot: verifiedSnaps[0]?.version ?? null,
  };
}

/* ------------------------------------------------------------------ */
/* Plaintext access (decrypt for issuer / recipient)                   */
/* ------------------------------------------------------------------ */

/** Return the plaintext body, decrypting with one of `user`'s keys if the document is private. */
export async function plainBodyOf(row: DocRow, user: { id: string } | null): Promise<PlainBody> {
  if (row.mode === 'public') {
    return {
      currency: row.currency, amount: row.amount, content: row.content,
      attachment: row.attachment_name && row.attachment_b64 ? { name: row.attachment_name, mime: row.attachment_mime ?? 'application/octet-stream', b64: row.attachment_b64 } : null,
    };
  }
  if (!user) throw new AppError('This is a private document. Please log in as the sender or the recipient.', 401);
  const { aesKey } = await unwrapFor(row, user.id);
  const pt = JSON.parse(aesGcmDecrypt(aesKey, row.enc_iv ?? '', row.enc_tag ?? '', row.enc_ciphertext ?? '', aadOf(row)).toString('utf8'));
  return {
    currency: pt.currency ?? null, amount: pt.amount ?? null, content: pt.content ?? null,
    attachment: pt.attachment ? { name: pt.attachment.name, mime: pt.attachment.mime, b64: pt.attachment.data } : null,
  };
}

/** Find which wrapped copy of the AES key belongs to this user and unwrap it with their private key. */
async function unwrapFor(row: DocRow, userId: string) {
  const { recipient, sender } = wrapsOf(row);
  const mine = await keysOf(userId);
  const candidates: { wrap: KeyWrap; key: KeyRow }[] = [];
  for (const w of [recipient, sender]) {
    if (!w) continue;
    const k = mine.find((x) => x.id === w.keyId);
    if (k) candidates.push({ wrap: w, key: k });
  }
  if (candidates.length === 0) {
    // Not addressed to this user: try their active key anyway, so the cryptography itself refuses.
    const k = mine.find((x) => x.active) ?? mine[0];
    if (!k) throw new DecryptionError('unwrap', 'You have no keys.');
    return { aesKey: unwrapKey(recipient, k.private_pem, k.algorithm), key: k, wrap: recipient };
  }
  const c = candidates[0];
  return { aesKey: unwrapKey(c.wrap, c.key.private_pem, c.key.algorithm), key: c.key, wrap: c.wrap };
}

export async function decryptDocument(id: string, user: SessionUser) {
  const row = await getRow(id);
  if (row.mode !== 'confidential') throw new AppError('This document is not encrypted.');
  try {
    const { aesKey, key, wrap } = await unwrapFor(row, user.id);
    const pt = JSON.parse(aesGcmDecrypt(aesKey, row.enc_iv ?? '', row.enc_tag ?? '', row.enc_ciphertext ?? '', aadOf(row)).toString('utf8'));
    await logEvent(id, 'decrypt', `${user.name} opened the private details with their key ${key.id}`);
    return {
      ok: true as const, key: { id: key.id, holder: user.name, algorithm: key.algorithm, fingerprint: key.fingerprint },
      keyWrap: wrap.keyWrap, aesKeyHex: aesKey.toString('hex'), asSender: wrap.keyId === row.enc_sender_key_id,
      body: {
        currency: pt.currency, amount: pt.amount, content: pt.content,
        attachment: pt.attachment ? { name: pt.attachment.name, mime: pt.attachment.mime, size: pt.attachment.size, sha256: pt.attachment.sha256, dataB64: pt.attachment.data } : null,
      },
    };
  } catch (e) {
    if (e instanceof DecryptionError) {
      await logEvent(id, 'decrypt', `${user.name} tried to open the private details — refused (${e.stage === 'unwrap' ? 'not their document' : 'encrypted data was modified'})`);
      return { ok: false as const, stage: e.stage, error: e.message, holder: user.name };
    }
    throw e;
  }
}

/* ------------------------------------------------------------------ */
/* Word file download                                                  */
/* ------------------------------------------------------------------ */

/**
 * Build the sealed Word file for a version, ALWAYS from the immutable signed snapshot
 * (never from the live row), so the download is genuine even if the database row was tampered with.
 */
export async function buildWordFile(id: string, version: number | null, user: SessionUser | null, baseUrl: string) {
  const snaps = await getSnapshots(id);
  if (!snaps.length) throw new AppError(`Document "${id}" was not found.`, 404);
  const checked = await Promise.all(snaps.map(async (s) => ({ s, ok: (await verifySnapshotRow(s)).valid })));
  const valid = checked.filter((x) => x.ok).map((x) => x.s);
  const snap = version ? valid.find((s) => s.version === version) : valid[0];
  if (!snap) throw new AppError(version ? `Version ${version} is not available or failed verification.` : 'No intact signed version is available.', 409);
  const row = JSON.parse(snap.row_json) as DocRow;
  if (row.mode === 'confidential' && (!user || (user.id !== row.issuer_id && user.id !== row.recipient_id))) {
    throw new AppError('Only the sender and the recipient can download this private document.', 403);
  }
  const body = await plainBodyOf(row, user);
  const seal: SealInfo = {
    docId: row.id, version: Number(row.version), sealId: row.file_digest!.slice(0, 16).toUpperCase(),
    signerName: row.issuer_name, sigAlg: row.sig_alg, issuedAt: row.issued_at, verifyUrl: `${baseUrl}/check`,
  };
  const bytes = row.doc_type === 'Word document'
    ? await sealUploadedDocx(Buffer.from(body.attachment!.b64, 'base64'), seal)
    : await buildFormDocx(formFieldsOf(row, body), seal);
  const safe = row.title.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'document';
  return { bytes, filename: `${safe}_${row.id}_v${row.version}_protected.docx`, mime: DOCX_MIME };
}

/* ------------------------------------------------------------------ */
/* Views                                                               */
/* ------------------------------------------------------------------ */

function preview(s: string | null | undefined, n: number) {
  if (!s) return s ?? null;
  return s.length > n ? s.slice(0, n) + '…' : s;
}

export function documentView(row: DocRow, me: SessionUser | null) {
  const att = attachmentDescriptor(row.attachment_name, row.attachment_mime, row.attachment_b64);
  const isParty = !!me && (me.id === row.issuer_id || me.id === row.recipient_id);
  return {
    id: row.id, version: Number(row.version), type: row.doc_type, title: row.title,
    issuer: { id: row.issuer_id, name: row.issuer_name }, recipient: { id: row.recipient_id, name: row.recipient_name },
    issuedAt: row.issued_at, mode: row.mode, currency: row.currency, amount: row.amount, content: row.content, attachment: att,
    encryption: row.mode === 'confidential'
      ? {
          scheme: 'AES-256-GCM', keyWrap: row.enc_key_wrap, senderKeyWrap: row.enc_sender_key_wrap, iv: row.enc_iv, tag: row.enc_tag,
          ciphertextPreview: preview(row.enc_ciphertext, 220), ciphertextBytes: Buffer.from(row.enc_ciphertext ?? '', 'base64').length,
          wrappedKey: row.enc_wrapped_key, recipientKeyId: row.enc_recipient_key_id, senderKeyId: row.enc_sender_key_id,
        }
      : null,
    permissions: {
      isIssuer: me?.id === row.issuer_id,
      isRecipient: me?.id === row.recipient_id,
      canDownload: row.mode === 'public' || isParty,
      canRestore: me?.id === row.issuer_id,
      canUpdate: me?.id === row.issuer_id,
      canDelete: me?.id === row.issuer_id,
      canDecrypt: row.mode === 'confidential' && !!me,
    },
  };
}

export async function listSnapshots(id: string) {
  const snaps = await getSnapshots(id);
  return Promise.all(snaps.map(async (s) => {
    const r = JSON.parse(s.row_json) as DocRow;
    return {
      version: s.version, createdAt: s.created_at, note: s.note, sha256: s.sha256, sigAlg: s.sig_alg, signerFp: s.signer_fp,
      summary: { title: r.title, amount: r.amount, currency: r.currency, recipient: r.recipient_name, mode: r.mode },
      check: await verifySnapshotRow(s),
    };
  }));
}

export async function listEvents(docId?: string, forUser?: string) {
  const db = await getDb();
  let rows: unknown[];
  if (docId) rows = await db.all('SELECT * FROM events WHERE doc_id = ? ORDER BY id DESC LIMIT 100', [docId]);
  else if (forUser) {
    rows = await db.all(
      `SELECT e.* FROM events e LEFT JOIN documents d ON d.id = e.doc_id
       WHERE d.issuer_id = ? OR d.recipient_id = ? ORDER BY e.id DESC LIMIT 15`,
      [forUser, forUser],
    );
  } else rows = [];
  return (rows as { id: number; doc_id: string | null; kind: string; message: string; detail: string | null; created_at: string }[]).map((e) => ({
    id: e.id, docId: e.doc_id, kind: e.kind, message: e.message, createdAt: e.created_at,
  }));
}

export async function getDocumentDetail(id: string, me: SessionUser | null) {
  const row = await getRow(id);
  return {
    document: documentView(row, me),
    verification: await verifyDocument(id),
    snapshots: await listSnapshots(id),
    events: await listEvents(id),
  };
}

export async function listDocumentsFor(me: SessionUser) {
  const rows = await (await getDb()).all<DocRow>('SELECT * FROM documents WHERE issuer_id = ? OR recipient_id = ? ORDER BY created_at DESC', [me.id, me.id]);
  return Promise.all(rows.map(async (r) => {
    const v = await verifyDocument(r.id);
    return {
      id: r.id, title: r.title, type: r.doc_type, mode: r.mode, version: Number(r.version),
      issuer: r.issuer_name, recipient: r.recipient_name, direction: r.issuer_id === me.id ? ('sent' as const) : ('received' as const),
      amount: r.mode === 'public' ? r.amount : null, currency: r.currency, issuedAt: r.issued_at,
      status: v.status, tamperedFields: v.tamperedFields.filter((f) => f.kind === 'data').map((f) => f.label),
    };
  }));
}

/* ------------------------------------------------------------------ */
/* Recovery & updates                                                  */
/* ------------------------------------------------------------------ */

export async function verifySnapshot(id: string, version: number) {
  const s = await (await getDb()).get<SnapshotRow>('SELECT * FROM snapshots WHERE doc_id = ? AND version = ?', [id, version]);
  if (!s) throw new AppError(`Version ${version} not found`, 404);
  return { version, check: await verifySnapshotRow(s) };
}

export async function restoreSnapshot(id: string, version: number, me: SessionUser) {
  const live = await getRow(id);
  const db = await getDb();
  if (me.id !== live.issuer_id) {
    const snap = await db.get<{ row_json: string }>('SELECT row_json FROM snapshots WHERE doc_id = ? ORDER BY version ASC LIMIT 1', [id]);
    const issuer = snap ? (JSON.parse(snap.row_json) as DocRow).issuer_id : live.issuer_id;
    if (me.id !== issuer) throw new AppError('Only the sender of this document can restore it.', 403);
  }
  const s = await db.get<SnapshotRow>('SELECT * FROM snapshots WHERE doc_id = ? AND version = ?', [id, version]);
  if (!s) throw new AppError(`Version ${version} not found`, 404);
  const check = await verifySnapshotRow(s);
  if (!check.valid) throw new AppError(`Refusing to restore version ${version}: the backup itself fails verification.`, 409);
  await writeRow({ ...(JSON.parse(s.row_json) as DocRow), updated_at: nowIso() }, false);
  await logEvent(id, 'restore', `${me.name} restored version ${version} after re-checking its protection`, { sha256: s.sha256 });
  return { restoredVersion: version, snapshotCheck: check, verification: await verifyDocument(id) };
}

export async function nextVersion(id: string): Promise<number> {
  const row = await (await getDb()).get<{ maxV: number | null }>('SELECT MAX(version) AS maxV FROM snapshots WHERE doc_id = ?', [id]);
  return (row?.maxV ?? 0) + 1;
}

/** Inputs for an official update (v+1). Word-document updates also pass the new file's paragraphs. */
export async function prepareUpdate(id: string, me: SessionUser, changes: { title?: string; amount?: string; currency?: string; content?: string; attachment?: IssueInput['attachment'] }) {
  const row = await getRow(id);
  if (me.id !== row.issuer_id) throw new AppError('Only the sender of this document can update it.', 403);
  if ((await verifyDocument(id)).status !== 'VERIFIED') throw new AppError('This record is currently TAMPERED — restore a good version before updating it.', 409);
  const body = await plainBodyOf(row, me);
  const input: IssueInput = {
    recipientId: row.recipient_id, docType: row.doc_type as DocType, mode: row.mode,
    title: changes.title?.trim() || row.title,
    currency: changes.currency ?? body.currency ?? undefined,
    amount: changes.amount ?? body.amount ?? undefined,
    content: changes.content ?? body.content ?? '',
    attachment: changes.attachment ?? body.attachment,
  };
  return { input, version: await nextVersion(id) };
}

function purgeDocStatements(docIds: string[]) {
  const placeholders = docIds.map(() => '?').join(',');
  return [
    { sql: 'DROP TRIGGER IF EXISTS snapshots_append_only_delete' },
    { sql: `DELETE FROM snapshots WHERE doc_id IN (${placeholders})`, params: docIds },
    { sql: `DELETE FROM events WHERE doc_id IN (${placeholders})`, params: docIds },
    { sql: `DELETE FROM documents WHERE id IN (${placeholders})`, params: docIds },
    { sql: SNAPSHOTS_DELETE_TRIGGER_SQL },
  ];
}

/**
 * Permanently delete one or more documents (and all their snapshots and events) to free database space.
 * Only the sender (issuer) of each document may delete it.
 */
export async function deleteDocuments(ids: string[], me: SessionUser) {
  const uniqueIds = [...new Set(ids.map((x) => x.trim()).filter(Boolean))];
  if (uniqueIds.length === 0) throw new AppError('Please choose at least one document to delete.');
  const db = await getDb();

  for (const id of uniqueIds) {
    const row = await getRow(id);
    if (me.id !== row.issuer_id) {
      const snap = await db.get<{ row_json: string }>('SELECT row_json FROM snapshots WHERE doc_id = ? ORDER BY version ASC LIMIT 1', [id]);
      const issuer = snap ? (JSON.parse(snap.row_json) as DocRow).issuer_id : row.issuer_id;
      if (me.id !== issuer) throw new AppError('Only the sender of a document can delete it.', 403);
    }
  }

  await db.batch(purgeDocStatements(uniqueIds), true);

  return { deleted: uniqueIds.length, ids: uniqueIds };
}

export async function deleteDocument(id: string, me: SessionUser) {
  return deleteDocuments([id], me);
}

/** Change the logged-in user's password (requires verifying their current password and revokes old sessions). */
export async function changePassword(me: SessionUser, oldPassword: string, newPassword: string) {
  const user = await getUser(me.id);
  if (!verifyPassword(oldPassword ?? '', user.password_hash)) {
    throw new AppError('Current password is incorrect.', 401);
  }
  if ((newPassword ?? '').length < 6) {
    throw new AppError('New password must be at least 6 characters.');
  }
  if (newPassword === oldPassword) {
    throw new AppError('New password must be different from your current password.');
  }
  const db = await getDb();
  await db.batch([
    { sql: 'UPDATE users SET password_hash = ? WHERE id = ?', params: [hashPassword(newPassword), user.id] },
    { sql: 'DELETE FROM sessions WHERE user_id = ?', params: [user.id] },
  ], true);
  await logEvent(null, 'account', `${user.name} changed their password`);
  return { ok: true };
}

/** Permanently delete the logged-in user's account, keys, sessions, and sent documents. */
export async function deleteAccount(me: SessionUser, password: string) {
  const user = await getUser(me.id);
  if (!verifyPassword(password ?? '', user.password_hash)) {
    throw new AppError('Current password is incorrect.', 401);
  }
  const db = await getDb();
  const sentDocs = await db.all<{ id: string }>('SELECT id FROM documents WHERE issuer_id = ?', [user.id]);
  const sentIds = sentDocs.map((d) => d.id);
  await db.batch([
    ...(sentIds.length > 0 ? purgeDocStatements(sentIds) : []),
    ...(user.email ? [{ sql: 'DELETE FROM email_otps WHERE email = ?', params: [user.email.toLowerCase()] }] : []),
    { sql: 'DELETE FROM sessions WHERE user_id = ?', params: [user.id] },
    { sql: 'DELETE FROM keys WHERE user_id = ?', params: [user.id] },
    { sql: 'DELETE FROM users WHERE id = ?', params: [user.id] },
  ], true);
  return { ok: true, deletedDocuments: sentIds.length };
}

/* ------------------------------------------------------------------ */
/* Email OTP (Signup & Forgot Password via Brevo)                      */
/* ------------------------------------------------------------------ */

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

function otpDigest(purpose: OtpPurpose, email: string, otp: string): string {
  return hmacSha256Hex(getHmacSecret(), `${purpose}:${email}:${otp.trim()}`);
}

async function storeAndSendOtp(purpose: OtpPurpose, email: string, name: string, payloadJson: string | null) {
  const otp = String(crypto.randomInt(100000, 1000000));
  const now = nowIso();
  const expiresAt = new Date(Date.now() + OTP_TTL_MS).toISOString();
  await sendOtpEmail(email, name, otp, purpose);
  const db = await getDb();
  await db.batch([
    { sql: 'DELETE FROM email_otps WHERE expires_at < ?', params: [now] },
    { sql: 'DELETE FROM email_otps WHERE email = ? AND purpose = ?', params: [email, purpose] },
    {
      sql: 'INSERT INTO email_otps (id,email,purpose,otp_hash,payload_json,attempts,expires_at,created_at) VALUES (?,?,?,?,?,?,?,?)',
      params: [randomId('OTP', 6), email, purpose, otpDigest(purpose, email, otp), payloadJson, 0, expiresAt, now],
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
  if (!row || row.expires_at < now) {
    throw new AppError('Verification code expired or not found. Please request a new code.', 400);
  }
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

export async function requestSignupOtp(input: {
  username: string; name: string; role?: string; email: string; password: string; keyAlgorithm?: KeyAlgorithm;
}) {
  const { username, name } = validateUsernameAndName(input.username, input.name);
  const email = normalizeEmail(input.email, true)!;
  if ((input.password ?? '').length < 6) throw new AppError('Password must be at least 6 characters.');
  const alg = input.keyAlgorithm ?? 'ECC-P256';
  if (alg !== 'ECC-P256' && alg !== 'RSA-2048') throw new AppError('Algorithm must be ECC-P256 or RSA-2048');
  if (await findUserByUsername(username)) throw new AppError(`The username "${username}" is already taken.`, 409);
  if (await findUserByEmail(email)) throw new AppError(`An account with "${email}" already exists.`, 409);

  const payload = JSON.stringify({
    username,
    name,
    role: (input.role ?? '').trim() || 'Member',
    email,
    passwordHash: hashPassword(input.password),
    keyAlgorithm: alg,
  });
  await storeAndSendOtp('signup', email, name, payload);
  return { ok: true, email };
}

export async function verifySignupOtp(emailRaw: string, otpRaw: string) {
  const email = normalizeEmail(emailRaw, true)!;
  const payloadJson = await verifyAndConsumeOtp('signup', email, otpRaw);
  if (!payloadJson) throw new AppError('Signup request data missing. Please start again.', 400);
  const p = JSON.parse(payloadJson) as {
    username: string; name: string; role: string; email: string; passwordHash: string; keyAlgorithm: KeyAlgorithm;
  };
  return insertUserAccount({ ...p, createdBy: null });
}

export async function requestPasswordResetOtp(emailRaw: string) {
  const email = normalizeEmail(emailRaw, true)!;
  const user = await findUserByEmail(email);
  if (user) {
    await storeAndSendOtp('reset', email, user.name, null);
  }
  return { ok: true, message: 'If an account with that email exists, a 6-digit verification code has been sent.' };
}

export async function resetPasswordWithOtp(emailRaw: string, otpRaw: string, newPassword: string) {
  const email = normalizeEmail(emailRaw, true)!;
  if ((newPassword ?? '').length < 6) throw new AppError('New password must be at least 6 characters.');
  await verifyAndConsumeOtp('reset', email, otpRaw);
  const user = await findUserByEmail(email);
  if (!user) throw new AppError('Account not found.', 404);
  const db = await getDb();
  await db.batch([
    { sql: 'UPDATE users SET password_hash = ? WHERE id = ?', params: [hashPassword(newPassword), user.id] },
    { sql: 'DELETE FROM sessions WHERE user_id = ?', params: [user.id] },
  ], true);
  await logEvent(null, 'account', `${user.name} reset their password via email verification`);
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */

export async function logEvent(docId: string | null, kind: string, message: string, detail?: unknown) {
  await (await getDb()).run(
    'INSERT INTO events (doc_id, kind, message, detail, created_at) VALUES (?,?,?,?,?)',
    [docId, kind, message, detail === undefined ? null : JSON.stringify(detail), nowIso()],
  );
}

export async function dashboardState(me: SessionUser | null) {
  const rawUsers = await listUsers();
  const users = await Promise.all(rawUsers.map(async (u) => {
    const k = await keysOf(u.id);
    const active = k.find((x) => x.active);
    return {
      ...publicUser(u), createdAt: u.created_at, createdBy: u.created_by,
      activeKey: active ? publicKeyView(active) : null, keyCount: k.length,
    };
  }));
  if (!me) return { me: null, users: users.map(({ activeKey: _a, ...u }) => u), documents: [], events: [], stats: null };
  const documents = await listDocumentsFor(me);
  return {
    me: publicUser(me),
    users,
    documents,
    events: await listEvents(undefined, me.id),
    stats: {
      sent: documents.filter((d) => d.direction === 'sent').length,
      received: documents.filter((d) => d.direction === 'received').length,
      verified: documents.filter((d) => d.status === 'VERIFIED').length,
      tampered: documents.filter((d) => d.status === 'TAMPERED').length,
    },
  };
}

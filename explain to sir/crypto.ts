/**
 * VeriTrust crypto toolbox (Node's built-in `crypto`, no certificates).
 *  - Keys: ECC P-256 or RSA-2048      - Hash: SHA-256      - Stamp: HMAC-SHA256
 *  - Signatures: ECDSA or RSA-PSS     - Encryption: AES-256-GCM, key locked with RSA-OAEP or ECIES
 */
import crypto from 'node:crypto';

export type KeyAlgorithm = 'ECC-P256' | 'RSA-2048';
export type SignatureAlgorithm = 'ECDSA-P256-SHA256' | 'RSA-PSS-SHA256';
export type KeyWrapAlgorithm = 'RSA-OAEP-SHA256' | 'ECIES-P256-HKDF-SHA256-AES256GCM';

const b64 = (s: string) => Buffer.from(s || '', 'base64');

/* ---------- 1. Keys ---------- */

/** Make a private key (secret pen) and public key (magnifying glass). */
export function generateKeyPair(algorithm: KeyAlgorithm): { publicPem: string; privatePem: string } {
  const enc = { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } } as const;
  const { publicKey, privateKey } = algorithm === 'ECC-P256'
    ? crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1', ...enc })
    : crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicExponent: 0x10001, ...enc });
  return { publicPem: publicKey, privatePem: privateKey };
}

/** The public key's "name tag": SHA-256 of the key, written as AB:CD:... */
export function fingerprint(publicPem: string): string {
  const der = crypto.createPublicKey(publicPem).export({ type: 'spki', format: 'der' });
  return sha256Hex(der).toUpperCase().match(/.{2}/g)!.join(':');
}

export function signatureAlgorithmFor(alg: KeyAlgorithm): SignatureAlgorithm {
  return alg === 'ECC-P256' ? 'ECDSA-P256-SHA256' : 'RSA-PSS-SHA256';
}

/* ---------- 2. Line up, fingerprint, stamp ---------- */

/** JSON with keys sorted A-Z, so the same document always gives the same text. */
export function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return '[' + value.map(canonicalize).join(',') + ']';
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalize(obj[k])).join(',') + '}';
}

export const sha256Hex = (data: string | Buffer) => crypto.createHash('sha256').update(data).digest('hex');
export const hmacSha256Hex = (secret: Buffer, data: string | Buffer) => crypto.createHmac('sha256', secret).update(data).digest('hex');

/** Compare two hex codes in constant time (no timing hints for attackers). */
export function safeEqualHex(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const ba = Buffer.from(a, 'hex'), bb = Buffer.from(b, 'hex');
  return ba.length === bb.length && ba.length > 0 && crypto.timingSafeEqual(ba, bb);
}

/* ---------- 3. Sign and verify ---------- */

const signOptions = (key: string, alg: KeyAlgorithm) => alg === 'RSA-2048'
  ? { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }
  : { key, dsaEncoding: 'der' as const };

/** SHA-256 the payload, then sign it with the private key. */
export function signPayload(privatePem: string, alg: KeyAlgorithm, payload: string): string {
  return crypto.sign('sha256', Buffer.from(payload, 'utf8'), signOptions(privatePem, alg)).toString('base64');
}

/** True only if this public key's owner really signed this payload. */
export function verifyPayload(publicPem: string, alg: KeyAlgorithm, payload: string, signatureB64: string): boolean {
  try { return crypto.verify('sha256', Buffer.from(payload, 'utf8'), signOptions(publicPem, alg), b64(signatureB64)); }
  catch { return false; }
}

/* ---------- 4. Hybrid encryption: AES box + locked envelope for the box key ---------- */

/** One copy of the AES key, locked for one person's public key. */
export interface KeyWrap {
  keyWrap: KeyWrapAlgorithm;
  wrappedKey: string;                // base64 (RSA-OAEP output, or ECIES: iv|ciphertext|tag)
  ephemeralPublicKey: string | null; // ECIES only
  keyId: string;
  keyFingerprint: string;
}
export interface WrapTarget { keyId: string; publicPem: string; algorithm: KeyAlgorithm; fingerprint: string }

export class DecryptionError extends Error {
  constructor(public stage: 'unwrap' | 'gcm', message: string) { super(message); }
}

const OAEP = { padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' };
// ECIES: a Diffie-Hellman shared secret -> HKDF -> 32-byte key that locks the AES key
const eciesKek = (shared: Buffer) => Buffer.from(crypto.hkdfSync('sha256', shared, Buffer.alloc(0), Buffer.from('VeriSeal ECIES key-wrap v1'), 32));

/** Lock the AES key for one person (RSA-OAEP for RSA keys, ECIES for ECC keys). */
export function wrapKey(aesKey: Buffer, target: WrapTarget): KeyWrap {
  const who = { keyId: target.keyId, keyFingerprint: target.fingerprint };
  if (target.algorithm === 'RSA-2048') {
    const wrapped = crypto.publicEncrypt({ key: target.publicPem, ...OAEP }, aesKey);
    return { keyWrap: 'RSA-OAEP-SHA256', wrappedKey: wrapped.toString('base64'), ephemeralPublicKey: null, ...who };
  }
  const eph = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const kek = eciesKek(crypto.diffieHellman({ privateKey: eph.privateKey, publicKey: crypto.createPublicKey(target.publicPem) }));
  const box = aesGcmEncryptWithKey(kek, aesKey);
  return {
    keyWrap: 'ECIES-P256-HKDF-SHA256-AES256GCM',
    wrappedKey: Buffer.concat([box.iv, box.ct, box.tag]).toString('base64'),
    ephemeralPublicKey: (eph.publicKey.export({ type: 'spki', format: 'der' }) as Buffer).toString('base64'),
    ...who,
  };
}

/** Unlock the AES key with my private key. Throws if my key does not fit. */
export function unwrapKey(w: KeyWrap, privatePem: string, algorithm: KeyAlgorithm): Buffer {
  try {
    if (w.keyWrap === 'RSA-OAEP-SHA256') {
      if (algorithm !== 'RSA-2048') throw new Error('key type mismatch');
      return crypto.privateDecrypt({ key: privatePem, ...OAEP }, b64(w.wrappedKey));
    }
    if (algorithm !== 'ECC-P256' || !w.ephemeralPublicKey) throw new Error('key type mismatch');
    const ephPub = crypto.createPublicKey({ key: b64(w.ephemeralPublicKey), format: 'der', type: 'spki' });
    const kek = eciesKek(crypto.diffieHellman({ privateKey: crypto.createPrivateKey(privatePem), publicKey: ephPub }));
    const blob = b64(w.wrappedKey);
    return aesGcmDecryptWithKey(kek, blob.subarray(0, 12), blob.subarray(blob.length - 16), blob.subarray(12, blob.length - 16));
  } catch (e) {
    throw new DecryptionError('unwrap', `Key unwrap (${w.keyWrap}) failed - this private key cannot open the document (${(e as Error).message}).`);
  }
}

/* AES-256-GCM core: the tag is a seal that breaks if the data (or `aad` label) is changed. */
function aesGcmEncryptWithKey(key: Buffer, data: Buffer, aad?: Buffer) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  if (aad) c.setAAD(aad);
  const ct = Buffer.concat([c.update(data), c.final()]);
  return { iv, ct, tag: c.getAuthTag() };
}
function aesGcmDecryptWithKey(key: Buffer, iv: Buffer, tag: Buffer, ct: Buffer, aad?: Buffer) {
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  if (aad) d.setAAD(aad);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]);
}

/** Lock data in an AES box with a brand-new random key. */
export function aesGcmEncrypt(plaintext: Buffer, aad: Buffer) {
  const key = crypto.randomBytes(32);
  const { iv, ct, tag } = aesGcmEncryptWithKey(key, plaintext, aad);
  return { key, iv: iv.toString('base64'), tag: tag.toString('base64'), ciphertext: ct.toString('base64') };
}

/** Open the AES box. Refuses if anything was changed. */
export function aesGcmDecrypt(key: Buffer, ivB64: string, tagB64: string, ciphertextB64: string, aad: Buffer): Buffer {
  try { return aesGcmDecryptWithKey(key, b64(ivB64), b64(tagB64), b64(ciphertextB64), aad); }
  catch { throw new DecryptionError('gcm', 'AES-256-GCM authentication FAILED - the encrypted data or its metadata was modified. Refusing to decrypt.'); }
}

export const randomId = (prefix: string, bytes = 4) => `${prefix}-${crypto.randomBytes(bytes).toString('hex').toUpperCase()}`;

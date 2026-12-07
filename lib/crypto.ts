/**
 * VeriSeal cryptographic primitives.
 *
 * Everything here uses Node's built-in `crypto` module (OpenSSL underneath).
 * No X.509 certificates / CAs / CRLs are used: trust is established by
 * pinning each user's public key (and its SHA-256 fingerprint) in the Key Vault.
 *
 *  - Keypairs ........ ECC NIST P-256 (secp256r1 / prime256v1) and RSA-2048
 *  - Hashing ......... SHA-256 over a canonical (deterministic) JSON payload
 *  - MAC ............. HMAC-SHA256 with a server-side secret (audit integrity tag)
 *  - Signatures ...... ECDSA P-256 with SHA-256, or RSA-PSS (MGF1-SHA256, salt 32)
 *  - Encryption ...... AES-256-GCM payload + key wrapping (recipient AND sender copy) with RSA-OAEP-SHA256,
 *                      or ECIES (ephemeral ECDH P-256 -> HKDF-SHA256 -> AES-256-GCM)
 */
import crypto from 'node:crypto';

export type KeyAlgorithm = 'ECC-P256' | 'RSA-2048';
export type SignatureAlgorithm = 'ECDSA-P256-SHA256' | 'RSA-PSS-SHA256';
export type KeyWrapAlgorithm = 'RSA-OAEP-SHA256' | 'ECIES-P256-HKDF-SHA256-AES256GCM';

export const ALGORITHMS = {
  hash: 'SHA-256',
  mac: 'HMAC-SHA256',
  symmetric: 'AES-256-GCM',
} as const;

/* ------------------------------------------------------------------ */
/* Keypairs & fingerprints                                             */
/* ------------------------------------------------------------------ */

export function generateKeyPair(algorithm: KeyAlgorithm): { publicPem: string; privatePem: string } {
  if (algorithm === 'ECC-P256') {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
      namedCurve: 'prime256v1', // = NIST P-256 = secp256r1
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    return { publicPem: publicKey, privatePem: privateKey };
  }
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicExponent: 0x10001,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return { publicPem: publicKey, privatePem: privateKey };
}

/** SHA-256 over the DER-encoded SubjectPublicKeyInfo, as colon-separated hex. */
export function fingerprint(publicPem: string): string {
  const der = crypto.createPublicKey(publicPem).export({ type: 'spki', format: 'der' });
  return sha256Hex(der).toUpperCase().match(/.{2}/g)!.join(':');
}

export function signatureAlgorithmFor(alg: KeyAlgorithm): SignatureAlgorithm {
  return alg === 'ECC-P256' ? 'ECDSA-P256-SHA256' : 'RSA-PSS-SHA256';
}

/* ------------------------------------------------------------------ */
/* Canonicalisation, hashing, HMAC                                     */
/* ------------------------------------------------------------------ */

/**
 * Deterministic JSON: object keys sorted recursively, no whitespace.
 * The same logical document always produces the same bytes, so its hash
 * and signature are reproducible by any verifier.
 */
export function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return '[' + value.map(canonicalize).join(',') + ']';
  const obj = value as Record<string, unknown>;
  return (
    '{' +
    Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort()
      .map((k) => JSON.stringify(k) + ':' + canonicalize(obj[k]))
      .join(',') +
    '}'
  );
}

export function sha256Hex(data: string | Buffer): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export function hmacSha256Hex(secret: Buffer, data: string | Buffer): string {
  return crypto.createHmac('sha256', secret).update(data).digest('hex');
}

/** Constant-time comparison of two hex strings. */
export function safeEqualHex(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const ba = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ba.length === bb.length && ba.length > 0 && crypto.timingSafeEqual(ba, bb);
}

/* ------------------------------------------------------------------ */
/* Digital signatures                                                  */
/* ------------------------------------------------------------------ */

function signOptions(key: string, alg: KeyAlgorithm) {
  return alg === 'RSA-2048'
    ? { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }
    : { key, dsaEncoding: 'der' as const };
}

/**
 * Sign the canonical payload. `crypto.sign('sha256', ...)` first computes
 * SHA-256(payload) - the same digest we store - and signs that digest with
 * ECDSA or RSA-PSS. Returns a Base64 signature.
 */
export function signPayload(privatePem: string, alg: KeyAlgorithm, payload: string): string {
  return crypto.sign('sha256', Buffer.from(payload, 'utf8'), signOptions(privatePem, alg)).toString('base64');
}

export function verifyPayload(publicPem: string, alg: KeyAlgorithm, payload: string, signatureB64: string): boolean {
  try {
    return crypto.verify(
      'sha256',
      Buffer.from(payload, 'utf8'),
      signOptions(publicPem, alg),
      Buffer.from(signatureB64 || '', 'base64'),
    );
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Hybrid encryption (AES-256-GCM + RSA-OAEP / ECIES key wrapping)     */
/* ------------------------------------------------------------------ */

/** One copy of the AES session key, wrapped for one person's public key. */
export interface KeyWrap {
  keyWrap: KeyWrapAlgorithm;
  wrappedKey: string; // base64 (RSA-OAEP output, or ECIES: wrapIv|wrappedKey|wrapTag)
  ephemeralPublicKey: string | null; // base64 DER SPKI (ECIES only)
  keyId: string;
  keyFingerprint: string;
}

export interface WrapTarget { keyId: string; publicPem: string; algorithm: KeyAlgorithm; fingerprint: string }

const ECIES_INFO = Buffer.from('VeriSeal ECIES key-wrap v1');

function eciesKek(sharedSecret: Buffer): Buffer {
  return Buffer.from(crypto.hkdfSync('sha256', sharedSecret, Buffer.alloc(0), ECIES_INFO, 32));
}

/** Wrap (encrypt) a 32-byte AES key for a recipient: RSA-OAEP-SHA256 for RSA keys, ECIES for P-256 keys. */
export function wrapKey(aesKey: Buffer, target: WrapTarget): KeyWrap {
  if (target.algorithm === 'RSA-2048') {
    const wrapped = crypto.publicEncrypt(
      { key: target.publicPem, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
      aesKey,
    );
    return { keyWrap: 'RSA-OAEP-SHA256', wrappedKey: wrapped.toString('base64'), ephemeralPublicKey: null, keyId: target.keyId, keyFingerprint: target.fingerprint };
  }
  const eph = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const shared = crypto.diffieHellman({ privateKey: eph.privateKey, publicKey: crypto.createPublicKey(target.publicPem) });
  const kek = eciesKek(shared);
  const wIv = crypto.randomBytes(12);
  const w = crypto.createCipheriv('aes-256-gcm', kek, wIv);
  const wct = Buffer.concat([w.update(aesKey), w.final()]);
  return {
    keyWrap: 'ECIES-P256-HKDF-SHA256-AES256GCM',
    wrappedKey: Buffer.concat([wIv, wct, w.getAuthTag()]).toString('base64'),
    ephemeralPublicKey: (eph.publicKey.export({ type: 'spki', format: 'der' }) as Buffer).toString('base64'),
    keyId: target.keyId,
    keyFingerprint: target.fingerprint,
  };
}

export class DecryptionError extends Error {
  constructor(public stage: 'unwrap' | 'gcm', message: string) {
    super(message);
  }
}

export function unwrapKey(w: KeyWrap, privatePem: string, algorithm: KeyAlgorithm): Buffer {
  try {
    if (w.keyWrap === 'RSA-OAEP-SHA256') {
      if (algorithm !== 'RSA-2048') throw new Error('key type mismatch');
      return crypto.privateDecrypt(
        { key: privatePem, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
        Buffer.from(w.wrappedKey, 'base64'),
      );
    }
    if (algorithm !== 'ECC-P256' || !w.ephemeralPublicKey) throw new Error('key type mismatch');
    const ephPub = crypto.createPublicKey({ key: Buffer.from(w.ephemeralPublicKey, 'base64'), format: 'der', type: 'spki' });
    const shared = crypto.diffieHellman({ privateKey: crypto.createPrivateKey(privatePem), publicKey: ephPub });
    const kek = eciesKek(shared);
    const blob = Buffer.from(w.wrappedKey, 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', kek, blob.subarray(0, 12));
    d.setAuthTag(blob.subarray(blob.length - 16));
    return Buffer.concat([d.update(blob.subarray(12, blob.length - 16)), d.final()]);
  } catch (e) {
    throw new DecryptionError('unwrap', `Key unwrap (${w.keyWrap}) failed - this private key cannot open the document (${(e as Error).message}).`);
  }
}

/** AES-256-GCM with a fresh random key and 96-bit nonce; `aad` is authenticated but not encrypted. */
export function aesGcmEncrypt(plaintext: Buffer, aad: Buffer) {
  const key = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return { key, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') };
}

export function aesGcmDecrypt(key: Buffer, ivB64: string, tagB64: string, ciphertextB64: string, aad: Buffer): Buffer {
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
    d.setAAD(aad);
    d.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([d.update(Buffer.from(ciphertextB64, 'base64')), d.final()]);
  } catch {
    throw new DecryptionError('gcm', 'AES-256-GCM authentication FAILED - the encrypted data or its metadata was modified. Refusing to decrypt.');
  }
}

export function randomId(prefix: string, bytes = 4): string {
  return `${prefix}-${crypto.randomBytes(bytes).toString('hex').toUpperCase()}`;
}

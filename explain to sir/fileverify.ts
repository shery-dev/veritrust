/**
 * Check a Word file that was downloaded from VeriSeal, possibly edited, and uploaded again.
 *
 *  1. Read the hidden seal properties (document ID, version, seal ID) — or find the ID in the seal text.
 *  2. Load that version's immutable signed snapshot (never the live row).
 *  3. Re-fingerprint every paragraph of the uploaded file with the same salt + server key.
 *  4. Verify the issuer's signature over the recomputed fingerprint list.
 *  5. If anything differs, run a longest-common-subsequence diff over the fingerprints to say exactly
 *     which paragraphs were changed, added or removed (with the original text when the viewer may see it).
 */
import { readDocx } from '../lib/docx';
import {
  fileSealCanonical, getKey, getSnapshots, logEvent, paragraphFingerprint, plainBodyOf, verifySnapshotRow,
  wordParagraphsOf, type DocRow,
} from './documents';
import { verifyPayload } from './crypto';
import { AppError } from '../lib/errors';
import type { SessionUser } from '../lib/auth';

export type FileStatus = 'GENUINE' | 'TAMPERED' | 'OUTDATED' | 'UNPROTECTED' | 'UNKNOWN';

export interface FileChange {
  kind: 'changed' | 'added' | 'removed';
  label: string;
  before: string | null; // original text (null if hidden / not applicable)
  after: string | null; // text found in the uploaded file
}

type Op = { op: 'eq' | 'del' | 'ins'; i: number; j: number };

/** Longest-common-subsequence edit script between two hash lists. */
function diff(a: string[], b: string[]): Op[] {
  const n = a.length, m = b.length;
  if (n * m > 6_000_000) {
    // Very large documents: fall back to position-by-position comparison.
    const ops: Op[] = [];
    for (let k = 0; k < Math.max(n, m); k++) {
      if (k < n && k < m) ops.push(a[k] === b[k] ? { op: 'eq', i: k, j: k } : { op: 'del', i: k, j: k }, ...(a[k] === b[k] ? [] : [{ op: 'ins' as const, i: k, j: k }]));
      else if (k < n) ops.push({ op: 'del', i: k, j: m });
      else ops.push({ op: 'ins', i: n, j: k });
    }
    return ops;
  }
  const L = new Int32Array((n + 1) * (m + 1));
  const at = (i: number, j: number) => i * (m + 1) + j;
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    L[at(i, j)] = a[i] === b[j] ? L[at(i + 1, j + 1)] + 1 : Math.max(L[at(i + 1, j)], L[at(i, j + 1)]);
  }
  const ops: Op[] = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { ops.push({ op: 'eq', i, j }); i++; j++; }
    else if (j >= m || (i < n && L[at(i + 1, j)] >= L[at(i, j + 1)])) { ops.push({ op: 'del', i, j }); i++; }
    else { ops.push({ op: 'ins', i, j }); j++; }
  }
  return ops;
}

export async function verifyUploadedFile(bytes: Buffer, fileName: string, me: SessionUser | null) {
  let doc;
  try { doc = await readDocx(bytes); } catch (e) { throw new AppError((e as Error).message); }

  const sealFound = !!(doc.props['VeriTrust.DocId'] ?? doc.props['VeriSeal.DocId']);
  let docId: string | null = doc.props['VeriTrust.DocId'] ?? doc.props['VeriSeal.DocId'] ?? null;
  const rawVersion = doc.props['VeriTrust.Version'] ?? doc.props['VeriSeal.Version'];
  let version = rawVersion ? Number(rawVersion) : null;
  const sealId = doc.props['VeriTrust.ProtectionId'] ?? doc.props['VeriSeal.SealId'] ?? null;
  if (!docId) {
    // The hidden properties were stripped (e.g. "Save as" in another editor): look for the ID in the visible protection text.
    const hay = doc.sealText || doc.paragraphs.map((p) => p.text).join('\n');
    docId = /\b(?:VT|VS)-[A-Z0-9]{4,}(?:-[A-Z0-9]+)*\b/.exec(hay)?.[0] ?? null;
    const v = /Version\s+(\d+)/i.exec(doc.sealText);
    if (v) version = Number(v[1]);
  }

  const base = { fileName, paragraphsInFile: doc.content.length };
  if (!docId) {
    return { ...base, status: 'UNPROTECTED' as FileStatus, message: 'This Word file has no VeriTrust protection, so it cannot be checked. Only files downloaded from VeriTrust carry protection.' };
  }

  const snaps = await getSnapshots(docId);
  if (!snaps.length) {
    return { ...base, status: 'UNKNOWN' as FileStatus, docId, message: `This file mentions document ${docId}, but no such document exists in this VeriTrust portal.` };
  }
  const latestVersion = Math.max(...snaps.map((s) => s.version));
  const snap = snaps.find((s) => s.version === (version ?? latestVersion));
  if (!snap) {
    return { ...base, status: 'UNKNOWN' as FileStatus, docId, message: `Document ${docId} exists, but version ${version} was never issued.` };
  }

  const snapCheck = await verifySnapshotRow(snap);
  const row = JSON.parse(snap.row_json) as DocRow;
  const units = JSON.parse(row.file_units ?? '[]') as [string, string][];
  const salt = row.file_salt ?? '';
  const uploaded = doc.content.map((t) => paragraphFingerprint(salt, t));

  // Cryptographic check: does the issuer's signature verify over the fingerprints of THIS file?
  const candidate = uploaded.map((h, i) => [units[i]?.[0] ?? `Paragraph ${i + 1}`, h] as [string, string]);
  const key = await getKey(row.signer_key_id);
  const signatureValid = !!key && verifyPayload(
    key.public_pem, key.algorithm,
    fileSealCanonical({ docId: row.id, version: Number(row.version), issuerKeyId: row.signer_key_id, salt, units: candidate }),
    row.file_sig ?? '',
  );
  const sealIdMatch = sealId ? sealId.toUpperCase() === (row.file_digest ?? '').slice(0, 16).toUpperCase() : null;

  // Original paragraph text, if this viewer is allowed to see it (public documents, or sender/recipient of private ones).
  let original: string[] | null = null;
  try {
    const body = await plainBodyOf(row, me);
    const paras = await wordParagraphsOf(row, body);
    if (paras.content.length === units.length) original = paras.content;
  } catch { original = null; }

  // Field/paragraph-level diff.
  const ops = diff(units.map((u) => u[1]), uploaded);
  const changes: FileChange[] = [];
  for (let k = 0; k < ops.length;) {
    if (ops[k].op === 'eq') { k++; continue; }
    const dels: Op[] = []; const ins: Op[] = [];
    while (k < ops.length && ops[k].op !== 'eq') { (ops[k].op === 'del' ? dels : ins).push(ops[k]); k++; }
    const pairs = Math.min(dels.length, ins.length);
    for (let p = 0; p < pairs; p++) {
      changes.push({ kind: 'changed', label: units[dels[p].i][0], before: original?.[dels[p].i] ?? null, after: doc.content[ins[p].j] });
    }
    for (const d of dels.slice(pairs)) changes.push({ kind: 'removed', label: units[d.i][0], before: original?.[d.i] ?? null, after: null });
    for (const n of ins.slice(pairs)) {
      const prev = n.i > 0 ? units[n.i - 1]?.[0] : null;
      changes.push({ kind: 'added', label: prev ? `New text after “${prev}”` : 'New text at the start', before: null, after: doc.content[n.j] });
    }
  }

  const genuine = signatureValid && changes.length === 0 && snapCheck.valid;
  const status: FileStatus = genuine ? (snap.version < latestVersion ? 'OUTDATED' : 'GENUINE') : 'TAMPERED';
  const isParty = !!me && (me.id === row.issuer_id || me.id === row.recipient_id);

  await logEvent(row.id, 'check', `${me ? me.name : 'Someone'} uploaded a Word file of version ${snap.version} — result: ${status}${changes.length ? ` (${changes.length} change${changes.length > 1 ? 's' : ''})` : ''}`);

  return {
    ...base,
    status,
    docId: row.id,
    version: snap.version,
    latestVersion,
    document: { title: row.title, type: row.doc_type, issuer: row.issuer_name, recipient: row.recipient_name, mode: row.mode, issuedAt: row.issued_at },
    signer: { name: row.issuer_name, sigAlg: row.sig_alg, fingerprint: row.signer_fp },
    checks: {
      sealFound, sealIdMatch, signatureValid, recordIntact: snapCheck.valid,
      paragraphsSigned: units.length, paragraphsUnchanged: ops.filter((o) => o.op === 'eq').length,
    },
    changes,
    originalVisible: !!original,
    canDownloadGenuine: row.mode === 'public' || isParty,
  };
}

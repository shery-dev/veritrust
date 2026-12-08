'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft, CheckCircle2, Download, FilePenLine, FileSearch, FileText, Fingerprint, History, KeyRound, ListChecks, Lock, RefreshCw,
  RotateCcw, ScrollText, ShieldAlert, ShieldCheck, Trash2, Unlock,
} from 'lucide-react';
import { api, btn, CheckRow, CopyButton, fmtAmount, fmtDate, HashBox, input, Pill, Spinner, StatusBadge, Technical } from '@/components/ui';
import EventKind from '@/components/EventKind';
import FileDrop, { type PickedFile } from '@/components/FileDrop';
import type { decryptDocument, getDocumentDetail, verifySnapshot } from '@/explain to sir/documents';

type Detail = Awaited<ReturnType<typeof getDocumentDetail>>;
type Verification = Detail['verification'];
type DecryptResult = Awaited<ReturnType<typeof decryptDocument>>;
type SnapCheck = Awaited<ReturnType<typeof verifySnapshot>>;
type Tab = 'checks' | 'history' | 'activity';

function friendly(column: string, value: string, currency: string | null) {
  if (column === 'amount') return fmtAmount(value, currency);
  if (column === 'issued_at') { const d = new Date(value); if (!isNaN(+d)) return fmtDate(value); }
  return value;
}

export default function DocumentPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [tab, setTab] = useState<Tab>('checks');

  const load = useCallback(async (animate = false) => {
    if (animate) setChecking(true);
    try {
      const [d] = await Promise.all([api<Detail>(`/api/documents/${encodeURIComponent(id)}`), animate ? new Promise((r) => setTimeout(r, 500)) : null]);
      setDetail(d); setError(null);
    } catch (e) { setError((e as Error).message); } finally { setChecking(false); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  async function deleteDoc() {
    if (!detail) return;
    if (!confirm(`Permanently delete "${detail.document.title}" (${detail.document.id}) and all its versions from the database? This cannot be undone.`)) return;
    setDeleting(true);
    try {
      await api(`/api/documents/${encodeURIComponent(detail.document.id)}`, { method: 'DELETE' });
      router.push('/');
      router.refresh();
    } catch (e) { setError((e as Error).message); setDeleting(false); }
  }

  if (error && !detail) {
    return (
      <div className="mx-auto max-w-md py-20 text-center">
        <ShieldAlert className="mx-auto h-12 w-12 text-rose-500" />
        <p className="mt-3 text-lg font-semibold text-slate-900">{error}</p>
        <Link href="/check" className={`${btn.ghost} mt-5`}>Back to Check a file</Link>
      </div>
    );
  }
  if (!detail) return <div className="flex items-center gap-3 py-20 text-slate-500"><Spinner /> Loading {id}…</div>;

  const { document: doc, verification: v } = detail;
  const ok = v.status === 'VERIFIED';
  const changes = v.tamperedFields.filter((f) => f.kind === 'data');
  const p = doc.permissions;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Home</Link>
        <span className="text-slate-300">/</span>
        <span className="font-mono text-sm text-slate-500">{doc.id}</span>
        <CopyButton text={typeof window !== 'undefined' ? window.location.href : doc.id} label="Copy link" />
        <div className="ml-auto flex flex-wrap gap-2">
          <button onClick={() => load(true)} disabled={checking} className={`${btn.ghost} py-2`}><RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} /> Check again</button>
          <Link href="/check" className={`${btn.ghost} py-2`}><FileSearch className="h-4 w-4" /> Check a returned file</Link>
          {p.canDownload && <a href={`/api/documents/${doc.id}/download`} className={`${btn.primary} py-2`}><Download className="h-4 w-4" /> Download Word file</a>}
          {p.canDelete && <button onClick={deleteDoc} disabled={deleting} className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 bg-white px-4 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50">{deleting ? <Spinner /> : <Trash2 className="h-4 w-4" />} Delete</button>}
        </div>
      </div>

      {/* Status of the stored record */}
      <div key={`${v.status}-${v.verifiedAt}`} className={`pop rounded-3xl border-2 p-6 ${checking ? 'opacity-60' : ''} ${ok ? 'border-emerald-200 bg-emerald-50' : 'shake border-rose-300 bg-rose-50'}`}>
        <div className="flex flex-wrap items-center gap-5">
          <span className={`grid h-16 w-16 shrink-0 place-items-center rounded-2xl text-white ${ok ? 'bg-emerald-600' : 'bg-rose-600'}`}>
            {ok ? <ShieldCheck className="h-9 w-9" /> : <ShieldAlert className="h-9 w-9" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className={`text-2xl font-extrabold ${ok ? 'text-emerald-900' : 'text-rose-900'}`}>{checking ? 'Checking…' : ok ? 'Genuine record' : 'Warning: the stored record was changed'}</h1>
              <StatusBadge status={v.status} size="lg" />
            </div>
            <p className={`mt-1 ${ok ? 'text-emerald-800' : 'text-rose-800'}`}>
              {ok
                ? <>VeriTrust&apos;s copy matches what <b>{v.signature.signerName}</b> protected (signature &amp; hash match).</>
                : <>Someone changed this record directly in the database after <b>{v.signature.signerName}</b> protected it.</>}
            </p>
            {!ok && changes.length > 0 && (
              <ul className="mt-3 space-y-1">
                {changes.map((f) => (
                  <li key={f.column} className="text-sm text-rose-900">
                    <b>{f.label}</b>: was <span className="rounded bg-white px-1.5 py-0.5 font-medium text-emerald-700">{friendly(f.column, f.expected, doc.currency)}</span>
                    {' '}→ now <span className="rounded bg-white px-1.5 py-0.5 font-medium text-rose-700">{friendly(f.column, f.actual, doc.currency)}</span>
                  </li>
                ))}
              </ul>
            )}
            {!ok && <p className="mt-2 text-sm text-rose-700">Downloads still give the genuine file — they are always built from the protected backup, never from the changed record.</p>}
          </div>
          {!ok && v.lastVerifiedSnapshot && p.canRestore && (
            <button onClick={() => setTab('history')} className={btn.primary}><RotateCcw className="h-4 w-4" /> Restore the original</button>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="lg:col-span-2"><Paper doc={doc} v={v} /></div>
        <div className="space-y-4 lg:col-span-3">
          <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1">
            {([['checks', 'Checks', ListChecks], ['history', 'Versions', History], ['activity', 'Activity', ScrollText]] as const).map(([k, label, Icon]) => (
              <button key={k} onClick={() => setTab(k)}
                className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium transition ${tab === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
                <Icon className="h-4 w-4" /> {label}
              </button>
            ))}
          </div>
          <div key={tab} className="fadein">
            {tab === 'checks' && <Checks detail={detail} />}
            {tab === 'history' && <Versions detail={detail} onChanged={() => load(true)} />}
            {tab === 'activity' && <ActivityLog detail={detail} />}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ================================================================== */

function Paper({ doc, v }: { doc: Detail['document']; v: Verification }) {
  const changed = new Set(v.tamperedFields.map((f) => f.column));
  const mark = (col: string) => (changed.has(col) ? 'rounded-lg bg-rose-50 px-2 -mx-2 ring-2 ring-rose-300' : '');
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-md">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-[0.2em] text-slate-400">{doc.type}</span>
        {doc.mode === 'confidential' ? <Pill tone="violet"><Lock className="h-3 w-3" /> Private</Pill> : <Pill>Normal</Pill>}
      </div>
      <h2 className={`mt-3 text-lg font-bold text-slate-900 ${mark('title')}`}>{doc.title}</h2>
      <div className="mt-5 grid grid-cols-2 gap-4 text-sm">
        <div className={mark('issuer_name')}><div className="text-xs text-slate-400">From</div><div className="font-medium">{doc.issuer.name}</div></div>
        <div className={mark('recipient_name')}><div className="text-xs text-slate-400">To</div><div className="font-medium">{doc.recipient.name}</div></div>
        <div className={mark('issued_at')}><div className="text-xs text-slate-400">Date</div><div className="font-medium">{fmtDate(doc.issuedAt)}</div></div>
        <div><div className="text-xs text-slate-400">Version</div><div className="font-medium">{doc.version}</div></div>
      </div>
      {doc.mode === 'public' ? (
        <>
          {doc.amount && (
            <div className={`mt-5 rounded-xl p-4 ${changed.has('amount') ? 'bg-rose-50 ring-2 ring-rose-300' : 'bg-slate-50'}`}>
              <div className="text-xs text-slate-400">Amount</div>
              <div className={`text-3xl font-bold ${changed.has('amount') ? 'text-rose-600' : 'text-slate-900'}`}>{fmtAmount(doc.amount, doc.currency)}</div>
            </div>
          )}
          <div className={`mt-5 ${mark('content')}`}>
            <div className="text-xs text-slate-400">{doc.type === 'Word document' ? 'Text of the Word file' : 'Details'}</div>
            <p className="mt-1 max-h-80 overflow-auto whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{doc.content || '—'}</p>
          </div>
        </>
      ) : (
        <div className="mt-5 rounded-xl bg-violet-50 p-5 text-center">
          <Lock className="mx-auto h-8 w-8 text-violet-500" />
          <div className="mt-2 font-semibold text-slate-800">The content is encrypted</div>
          <p className="mt-1 text-sm text-slate-500">Only {doc.issuer.name} and {doc.recipient.name} can open it — see the <b>Checks</b> tab.</p>
        </div>
      )}
      <div className="mt-6 flex items-center gap-2 border-t border-dashed border-slate-200 pt-4 text-xs text-slate-400">
        <Fingerprint className="h-4 w-4" /> Protected by {v.signature.signerName} · Protection ID {v.wordSeal.sealId}
      </div>
    </div>
  );
}

function Checks({ detail }: { detail: Detail }) {
  const { verification: v, document: doc } = detail;
  const keyOk = v.signature.valid && v.signature.fingerprintMatch && v.signature.algorithmMatch;
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">These checks are about VeriTrust&apos;s <b>stored record</b>. To check a Word file someone gave you, use <Link href="/check" className="font-medium text-emerald-700 hover:underline">Check a file</Link>.</p>
      <BigCheck ok={v.hash.match} n={1} title={v.hash.match ? 'Contents are unchanged' : 'Contents have changed'} tech="SHA-256 hash"
        text="We recalculated the document's fingerprint from the stored record and compared it with the one saved when it was protected.">
        <div className="grid gap-2 md:grid-cols-2">
          <HashBox label="Saved when protected" value={v.hash.stored} tone={v.hash.match ? 'ok' : 'bad'} />
          <HashBox label="Calculated now" value={v.hash.recomputed} tone={v.hash.match ? 'ok' : 'bad'} />
        </div>
      </BigCheck>
      <BigCheck ok={keyOk} n={2} title={keyOk ? `Signed by ${v.signature.signerName}` : `Not a valid signature from ${v.signature.signerName}`} tech={`Digital signature · ${v.signature.algorithm}`}
        text={`Checked with ${v.signature.signerName}'s public key. Only their private key could make a signature that fits these exact contents.`}>
        <HashBox label="Registered key fingerprint" value={v.signature.registeredFingerprint} tone="ok" />
        <HashBox label="Signature (Base64)" value={v.signature.signatureB64} />
      </BigCheck>
      <BigCheck ok={v.hmac.match} n={3} title={v.hmac.match ? 'Saved through VeriTrust' : 'Changed outside VeriTrust'} tech="HMAC-SHA256"
        text="VeriTrust adds its own secret stamp to every record. A record edited directly in the database won't have a valid stamp.">
        <div className="grid gap-2 md:grid-cols-2">
          <HashBox label="Stored stamp" value={v.hmac.stored} tone={v.hmac.match ? 'ok' : 'bad'} />
          <HashBox label="Calculated now" value={v.hmac.recomputed} tone={v.hmac.match ? 'ok' : 'bad'} />
        </div>
      </BigCheck>
      <BigCheck ok={v.wordSeal.valid} n={4} title={v.wordSeal.valid ? 'Word-file protection is valid' : 'Word-file protection is broken'} tech="Signed paragraph fingerprints (HMAC-SHA256)"
        text={`The Word file's ${v.wordSeal.paragraphs} paragraphs each have a fingerprint, signed by ${v.signature.signerName}. This is what lets VeriTrust pinpoint edits in a returned file.`}>
        <p className="text-xs text-slate-500">Protection ID (first 16 hex digits of the SHA-256 of the signed fingerprint list): <span className="font-mono">{v.wordSeal.sealId}</span></p>
      </BigCheck>
      {doc.encryption && <Unlocker detail={detail} />}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="font-semibold text-slate-900">For the technically curious</h3>
        <Technical label="Show algorithms and raw data">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <Meta k="Hash" val="SHA-256" /><Meta k="Stamp" val="HMAC-SHA256" />
            <Meta k="Signature" val={v.signature.algorithm} /><Meta k="Signer key" val={v.signature.keyAlgorithm ?? '—'} />
            <Meta k="Encryption" val={doc.encryption ? 'AES-256-GCM' : 'none'} /><Meta k="Key wrapping" val={doc.encryption ? `${doc.encryption.keyWrap} / ${doc.encryption.senderKeyWrap}` : '—'} />
          </dl>
          {doc.encryption && (<><HashBox label="Nonce / IV" value={doc.encryption.iv} /><HashBox label="GCM tag" value={doc.encryption.tag} /><HashBox label={`Encrypted data (${doc.encryption.ciphertextBytes} bytes)`} value={doc.encryption.ciphertextPreview} /></>)}
          <div>
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Exact data that was hashed & signed (canonical JSON)</div>
            <pre className="hash max-h-64 overflow-auto rounded-lg bg-slate-50 p-3 text-[11px] text-slate-600">{pretty(v.canonical)}</pre>
          </div>
        </Technical>
      </div>
    </div>
  );
}

const pretty = (s: string) => { try { return JSON.stringify(JSON.parse(s), null, 2); } catch { return s; } };
function Meta({ k, val }: { k: string; val: string }) {
  return <div><dt className="text-xs text-slate-400">{k}</dt><dd className="font-mono text-xs text-slate-800">{val}</dd></div>;
}

function BigCheck({ ok, n, title, text, tech, children }: { ok: boolean; n: number; title: string; text: string; tech: string; children: React.ReactNode }) {
  return (
    <div className={`rounded-2xl border bg-white p-5 shadow-sm ${ok ? 'border-slate-200' : 'border-rose-300'}`}>
      <div className="flex items-start gap-4">
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-lg font-bold text-white ${ok ? 'bg-emerald-500' : 'bg-rose-500'}`}>{ok ? '✓' : '✗'}</span>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-slate-400">Check {n} · {tech}</div>
          <h3 className={`font-bold ${ok ? 'text-slate-900' : 'text-rose-700'}`}>{title}</h3>
          <p className="mt-1 text-sm text-slate-600">{text}</p>
          <Technical>{children}</Technical>
        </div>
      </div>
    </div>
  );
}

function Unlocker({ detail }: { detail: Detail }) {
  const doc = detail.document;
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<DecryptResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function unlock() {
    setBusy(true); setErr(null); setRes(null);
    try { setRes(await api<DecryptResult>(`/api/documents/${doc.id}/decrypt`, { body: {} })); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="rounded-2xl border border-violet-200 bg-violet-50/50 p-5">
      <h3 className="flex items-center gap-2 font-bold text-slate-900"><Unlock className="h-5 w-5 text-violet-600" /> Open the private content</h3>
      <p className="mt-1 text-sm text-slate-600">
        {doc.permissions.isIssuer || doc.permissions.isRecipient
          ? 'Your private key can unlock this document.'
          : `This document is for ${doc.recipient.name}. You can try, but your key won't fit.`}
      </p>
      {doc.permissions.canDecrypt
        ? <button onClick={unlock} disabled={busy} className={`${btn.primary} mt-4 bg-violet-600 hover:bg-violet-700`}>{busy ? <Spinner /> : <KeyRound className="h-4 w-4" />} Open with my key</button>
        : <Link href="/login" className={`${btn.ghost} mt-4`}>Log in to open</Link>}
      {err && <p className="mt-3 text-sm text-rose-600">{err}</p>}
      {res && !res.ok && (
        <div className="pop mt-4 rounded-xl border border-rose-200 bg-white p-4">
          <div className="flex items-center gap-2 font-semibold text-rose-700"><Lock className="h-4 w-4" /> {res.stage === 'unwrap' ? 'Your key does not fit — this document was not sent to you' : 'The encrypted data was tampered with — refused to open'}</div>
          <Technical><p className="text-xs text-slate-500">{res.error}</p></Technical>
        </div>
      )}
      {res && res.ok && (
        <div className="pop mt-4 rounded-xl border border-emerald-200 bg-white p-4">
          <div className="flex items-center gap-2 font-semibold text-emerald-700"><CheckCircle2 className="h-4 w-4" /> Opened with your key{res.asSender ? ' (sender copy)' : ''}</div>
          {res.body.amount && <div className="mt-3 text-2xl font-bold text-slate-900">{fmtAmount(res.body.amount, res.body.currency)}</div>}
          <p className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap text-sm text-slate-700">{res.body.content}</p>
          <Technical>
            <p className="text-xs text-slate-500">{res.keyWrap} unwrapped the AES-256 key, then AES-256-GCM decrypted and authenticated the data.</p>
            <HashBox label="Recovered AES-256 key" value={res.aesKeyHex} />
          </Technical>
        </div>
      )}
    </div>
  );
}

function Versions({ detail, onChanged }: { detail: Detail; onChanged: () => void }) {
  const { verification: v, document: doc } = detail;
  const [checks, setChecks] = useState<Record<number, SnapCheck>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showUpdate, setShowUpdate] = useState(false);
  const [upd, setUpd] = useState({ title: doc.title, amount: doc.amount ?? '', content: doc.content ?? '', note: '' });
  const [newFile, setNewFile] = useState<PickedFile | null>(null);
  const isWord = doc.type === 'Word document';

  async function check(version: number) {
    setBusy(`c${version}`);
    try {
      const [r] = await Promise.all([api<SnapCheck>(`/api/documents/${doc.id}/snapshots/${version}`), new Promise((res) => setTimeout(res, 400))]);
      setChecks((c) => ({ ...c, [version]: r }));
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(null); }
  }
  async function restore(version: number) {
    setBusy(`r${version}`); setMsg(null);
    try {
      await api(`/api/documents/${doc.id}/restore`, { body: { version } });
      setMsg({ ok: true, text: `Version ${version} was checked and restored.` });
      onChanged();
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(null); }
  }
  async function submitUpdate(e: React.FormEvent) {
    e.preventDefault();
    setBusy('upd'); setMsg(null);
    try {
      const changes: Record<string, unknown> = { title: upd.title };
      if (isWord) { if (newFile) changes.attachment = { name: newFile.name, mime: newFile.mime, b64: newFile.b64 }; }
      else {
        if (doc.mode === 'public' || upd.amount) changes.amount = upd.amount;
        if (doc.mode === 'public' || upd.content) changes.content = upd.content;
      }
      const r = await api<{ version: number }>(`/api/documents/${doc.id}/amend`, { body: { changes, note: upd.note } });
      setMsg({ ok: true, text: `Re-protected as version ${r.version}. Download the new Word file — older files will now show as "older version".` });
      setShowUpdate(false); setNewFile(null); onChanged();
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(null); }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">Every official version is kept as a <b>protected backup that can&apos;t be edited</b>. You can download the Word file of any version.</p>
      {msg && <div className={`pop rounded-xl border px-4 py-3 text-sm font-medium ${msg.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-700'}`}>{msg.text}</div>}

      {detail.snapshots.map((s) => {
        const isLive = s.version === doc.version && v.status === 'VERIFIED';
        const best = s.version === v.lastVerifiedSnapshot && v.status === 'TAMPERED';
        const c = checks[s.version];
        return (
          <div key={s.version} className={`rounded-2xl border-2 bg-white p-5 shadow-sm ${best ? 'border-emerald-400' : 'border-slate-200'}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-lg font-bold text-slate-900">Version {s.version}</span>
              {s.check.valid ? <Pill tone="emerald"><ShieldCheck className="h-3 w-3" /> Backup intact</Pill> : <Pill tone="rose"><ShieldAlert className="h-3 w-3" /> Backup damaged</Pill>}
              {isLive && <Pill tone="sky">Current</Pill>}
              {best && <Pill tone="emerald">⭐ Latest good version</Pill>}
              <span className="ml-auto text-xs text-slate-400">{fmtDate(s.createdAt)}</span>
            </div>
            <p className="mt-1 text-sm text-slate-500">{s.note}</p>
            <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-sm text-slate-700">
              <span><span className="text-slate-400">Title:</span> {s.summary.title}</span>
              {(s.summary.amount || s.summary.mode === 'confidential') && <span><span className="text-slate-400">Amount:</span> {s.summary.mode === 'confidential' ? '🔒 encrypted' : fmtAmount(s.summary.amount, s.summary.currency)}</span>}
            </div>
            {c && (
              <div className="pop mt-3 rounded-xl bg-slate-50 p-3">
                <CheckRow ok={c.check.hashMatch} label="Backup contents unchanged" detail="SHA-256" />
                <CheckRow ok={c.check.signatureValid && c.check.fingerprintMatch} label={`Signed by ${c.check.signerName}`} detail={c.check.sigAlg} />
                <CheckRow ok={c.check.hmacMatch} label="VeriTrust stamp valid" detail="HMAC-SHA256" />
                <CheckRow ok={c.check.wordSealOk} label="Word-file protection valid" detail="signed paragraph fingerprints" />
              </div>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <button onClick={() => check(s.version)} disabled={!!busy} className={btn.ghost}>{busy === `c${s.version}` ? <Spinner /> : <Fingerprint className="h-4 w-4" />} Check this backup</button>
              {doc.permissions.canDownload && s.check.valid && <a href={`/api/documents/${doc.id}/download?version=${s.version}`} className={btn.ghost}><Download className="h-4 w-4" /> Word file</a>}
              {doc.permissions.canRestore && !isLive && (
                <button onClick={() => restore(s.version)} disabled={!!busy || !s.check.valid} className={btn.primary}>{busy === `r${s.version}` ? <Spinner /> : <RotateCcw className="h-4 w-4" />} Restore this version</button>
              )}
            </div>
          </div>
        );
      })}

      {doc.permissions.canUpdate && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 font-semibold text-slate-900"><FilePenLine className="h-4 w-4 text-slate-400" /> Make an official update</h3>
              <p className="mt-0.5 text-sm text-slate-500">Need to change something legitimately? Re-protect it as a new version with your key.</p>
            </div>
            <button onClick={() => setShowUpdate((s) => !s)} className={btn.ghost}>{showUpdate ? 'Cancel' : 'Update'}</button>
          </div>
          {showUpdate && (v.status !== 'VERIFIED'
            ? <p className="mt-4 text-sm text-rose-600">Restore a good version first — VeriTrust won&apos;t protect on top of tampered data.</p>
            : (
              <form onSubmit={submitUpdate} className="fadein mt-4 space-y-3">
                <input className={input} value={upd.title} onChange={(e) => setUpd({ ...upd, title: e.target.value })} placeholder="Title" />
                {isWord ? (
                  <FileDrop value={newFile} onChange={setNewFile} compact title="Drop the corrected Word file" hint="optional — leave empty to keep the current file" />
                ) : (
                  <>
                    <input className={input} value={upd.amount} onChange={(e) => setUpd({ ...upd, amount: e.target.value })} placeholder={doc.mode === 'confidential' ? 'New amount (blank = keep)' : 'Amount'} />
                    <textarea className={`${input} min-h-24`} value={upd.content} onChange={(e) => setUpd({ ...upd, content: e.target.value })} placeholder={doc.mode === 'confidential' ? 'New details (blank = keep)' : 'Details'} />
                  </>
                )}
                <input className={input} value={upd.note} onChange={(e) => setUpd({ ...upd, note: e.target.value })} placeholder="Reason for the update (e.g. corrected amount)" />
                <button className={btn.primary} disabled={busy === 'upd'}>{busy === 'upd' ? <Spinner /> : <CheckCircle2 className="h-4 w-4" />} Re-protect as a new version</button>
              </form>
            ))}
        </div>
      )}
    </div>
  );
}

function ActivityLog({ detail }: { detail: Detail }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="font-semibold text-slate-900">Everything that happened to this document</h3>
      <ul className="mt-4 space-y-3">
        {detail.events.length === 0 && <li className="text-sm text-slate-500">Nothing yet.</li>}
        {detail.events.map((e) => (
          <li key={e.id} className="flex gap-3 border-b border-slate-100 pb-3 text-sm last:border-0">
            <EventKind kind={e.kind} />
            <div className="min-w-0 flex-1">
              <div className={e.message.includes('TAMPERED') || e.message.includes('refused') ? 'text-rose-700' : 'text-slate-700'}>{e.message}</div>
              <div className="text-xs text-slate-400">{fmtDate(e.createdAt)}</div>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex items-center gap-2 text-xs text-slate-400"><FileText className="h-3.5 w-3.5" /> Document ID {detail.document.id}</div>
    </div>
  );
}

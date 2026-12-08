'use client';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight, Award, CheckCircle2, Download, FileSignature, FileText, FileUp, Handshake, Lock, LogIn, Mail, Receipt, Unlock,
} from 'lucide-react';
import { api, Avatar, btn, CopyButton, HashBox, input, shortHash, Spinner, Technical } from '@/components/ui';
import FileDrop, { type PickedFile } from '@/components/FileDrop';
import { useMe } from '@/components/useMe';
import type { dashboardState, issueDocument } from '@/explain to sir/documents';

type State = Awaited<ReturnType<typeof dashboardState>>;
type Result = Awaited<ReturnType<typeof issueDocument>>;
type FormType = 'Invoice' | 'Certificate' | 'Agreement';

const TYPES: { type: FormType; icon: React.ElementType; sample: { title: string; currency: string; amount: string; content: string } }[] = [
  { type: 'Invoice', icon: Receipt, sample: { title: 'Invoice INV-2026-0188 — Security Monitoring', currency: 'USD', amount: '2750.00', content: 'Security monitoring for November: USD 2,250.00\nEmergency support call-out: USD 500.00\nPlease pay within 15 days.' } },
  { type: 'Certificate', icon: Award, sample: { title: 'Certificate of Completion — Cyber Security Basics', currency: '', amount: '', content: 'This certifies that the recipient has completed the Cyber Security Basics course.\nFinal grade: A' } },
  { type: 'Agreement', icon: Handshake, sample: { title: 'Service Agreement — Data Protection', currency: 'USD', amount: '12000.00', content: 'Both parties agree to keep customer data encrypted at all times.\nAny security breach must be reported within 72 hours.\nThis agreement runs for 12 months.' } },
];

export default function CreatePage() {
  const { me, loading } = useMe();
  if (loading) return <div className="flex items-center gap-2 py-20 text-slate-500"><Spinner /> Loading…</div>;
  if (!me) {
    return (
      <div className="mx-auto max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <LogIn className="mx-auto h-10 w-10 text-slate-400" />
        <h1 className="mt-3 text-xl font-bold text-slate-900">Log in to protect documents</h1>
        <p className="mt-1 text-slate-500">Documents are protected with your own digital key, so you need an account.</p>
        <div className="mt-5 flex justify-center gap-2"><Link href="/login" className={btn.primary}>Log in</Link><Link href="/signup" className={btn.ghost}>Sign up</Link></div>
      </div>
    );
  }
  return <CreateForm myId={me.id} myName={me.name} />;
}

function CreateForm({ myId, myName }: { myId: string; myName: string }) {
  const [state, setState] = useState<State | null>(null);
  const [source, setSource] = useState<'form' | 'word'>('form');
  const [docType, setDocType] = useState<FormType>('Invoice');
  const [f, setF] = useState(TYPES[0].sample);
  const [word, setWord] = useState<PickedFile | null>(null);
  const [wordTitle, setWordTitle] = useState('');
  const [recipientId, setRecipientId] = useState('');
  const [priv, setPriv] = useState(false);
  const [preview, setPreview] = useState<Result | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    api<State>('/api/state').then((s) => {
      setState(s);
      const others = s.users.filter((u) => u.id !== myId);
      setRecipientId((r) => r || (others.find((u) => u.id === 'bob') ?? others[0])?.id || '');
    }).catch((e) => setError(e.message));
  }, [myId]);

  const payload = useMemo(() => (source === 'form'
    ? { docType, recipientId, mode: priv ? 'confidential' : 'public', title: f.title, currency: f.currency, amount: f.amount, content: f.content, attachment: null }
    : { docType: 'Word document', recipientId, mode: priv ? 'confidential' : 'public', title: wordTitle || word?.name.replace(/\.docx$/i, '') || '', attachment: word ? { name: word.name, mime: word.mime, b64: word.b64 } : null }
  ), [source, docType, recipientId, priv, f, word, wordTitle]);

  const ready = !!recipientId && (source === 'form' ? !!f.title.trim() : !!word);

  // Live preview of the real pipeline (nothing is stored).
  useEffect(() => {
    if (result || !ready) { setPreview(null); return; }
    const my = ++seq.current;
    const t = setTimeout(async () => {
      try {
        const p = await api<Result>('/api/documents/preview', { body: payload });
        if (my === seq.current) { setPreview(p); setError(null); }
      } catch (e) { if (my === seq.current) { setPreview(null); setError((e as Error).message); } }
    }, 400);
    return () => clearTimeout(t);
  }, [payload, result, ready]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true); setError(null);
    try { setResult(await api<Result>('/api/documents', { body: payload })); }
    catch (err) { setError((err as Error).message); } finally { setSubmitting(false); }
  }

  const others = (state?.users ?? []).filter((u) => u.id !== myId);
  const recipient = others.find((u) => u.id === recipientId);

  /* ---------------------------- Success ---------------------------- */
  if (result) {
    return (
      <div className="pop mx-auto max-w-2xl rounded-3xl border border-emerald-200 bg-white p-8 shadow-sm">
        <div className="text-center">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-emerald-100 text-emerald-600"><CheckCircle2 className="h-9 w-9" /></span>
          <h1 className="mt-4 text-2xl font-bold text-slate-900">Protected and sent to {recipient?.name}</h1>
          <p className="mt-2 text-slate-600">
            It&apos;s in {recipient?.name}&apos;s VeriTrust inbox{priv ? ' (encrypted — only you two can open it)' : ''}. Download the protected Word file to send it any way you like.
          </p>
        </div>
        <a href={`/api/documents/${result.docId}/download`} className={`${btn.primary} mt-6 w-full py-4 text-base`}>
          <Download className="h-5 w-5" /> Download protected Word file (.docx)
        </a>
        <div className="mt-6 rounded-2xl bg-slate-50 p-5">
          <h2 className="font-semibold text-slate-900">What to do next</h2>
          <ol className="mt-3 space-y-2 text-sm text-slate-600">
            <li className="flex gap-2"><Mail className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /> Send the .docx file to {recipient?.name} by email, chat or USB.</li>
            <li className="flex gap-2"><FileText className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /> They can open it in Word normally. If anyone edits it, the protection breaks.</li>
            <li className="flex gap-2"><FileUp className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /> When a copy comes back, upload it on <Link href="/check" className="font-medium text-emerald-700 hover:underline">Check a file</Link> to see if it was changed.</li>
          </ol>
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3 text-sm">
          <span className="text-slate-500">Document ID</span><span className="font-mono font-bold text-slate-900">{result.docId}</span><CopyButton text={result.docId} label="Copy" />
        </div>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href={`/verify/${result.docId}`} className={btn.ghost}>Open document page <ArrowRight className="h-4 w-4" /></Link>
          <button className={btn.ghost} onClick={() => { setResult(null); setWord(null); setWordTitle(''); }}>Protect another</button>
        </div>
      </div>
    );
  }

  /* ----------------------------- Form ------------------------------ */
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold text-slate-900">Protect a document</h1>
        <p className="mt-2 text-slate-600">It will be protected with <b>{myName}</b>&apos;s digital key and delivered to the recipient. You&apos;ll get a protected Word file to download.</p>
      </div>

      <div className="grid gap-8 lg:grid-cols-5">
        <form onSubmit={submit} className="space-y-6 lg:col-span-3">
          <Section n={1} title="How do you want to create it?">
            <div className="grid gap-3 sm:grid-cols-2">
              <Choice active={source === 'form'} onClick={() => setSource('form')} icon={FileSignature} title="Fill in a form" text="Invoice, certificate or agreement — we create the Word file for you." />
              <Choice active={source === 'word'} onClick={() => setSource('word')} icon={FileUp} title="Upload my own Word file" text="Protect any .docx you already have, exactly as it is." />
            </div>
          </Section>

          {source === 'form' ? (
            <Section n={2} title="What does it say?">
              <div className="mb-4 grid grid-cols-3 gap-3">
                {TYPES.map((t) => (
                  <button type="button" key={t.type} onClick={() => { setDocType(t.type); setF(t.sample); }}
                    className={`rounded-xl border-2 p-3 text-center transition ${docType === t.type ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200 hover:border-slate-300'}`}>
                    <t.icon className={`mx-auto h-6 w-6 ${docType === t.type ? 'text-emerald-600' : 'text-slate-400'}`} />
                    <div className="mt-1.5 text-sm font-semibold text-slate-800">{t.type}</div>
                  </button>
                ))}
              </div>
              <div className="space-y-4">
                <Field label="Title"><input className={input} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required /></Field>
                <div className="grid grid-cols-3 gap-3">
                  <Field label="Currency"><input className={input} value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value.toUpperCase().slice(0, 3) })} placeholder="USD" /></Field>
                  <div className="col-span-2"><Field label="Amount (optional)"><input className={input} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="1500.00" inputMode="decimal" /></Field></div>
                </div>
                <Field label="Details (each line becomes a paragraph)"><textarea className={`${input} min-h-32`} value={f.content} onChange={(e) => setF({ ...f, content: e.target.value })} /></Field>
              </div>
            </Section>
          ) : (
            <Section n={2} title="Choose your Word file">
              <FileDrop value={word} onChange={setWord} />
              {word && (
                <div className="mt-4"><Field label="Title (shown in VeriTrust)">
                  <input className={input} value={wordTitle} placeholder={word.name.replace(/\.docx$/i, '')} onChange={(e) => setWordTitle(e.target.value)} />
                </Field></div>
              )}
              <p className="mt-3 text-xs text-slate-500">Your file is kept exactly as it is — VeriTrust only adds a small protection block at the end and hidden verification metadata.</p>
            </Section>
          )}

          <Section n={3} title="Who is it for?">
            {others.length === 0 ? <p className="text-sm text-slate-500">No other people yet. <Link href="/people" className="text-emerald-700 underline">Add someone</Link> first.</p> : (
              <div className="grid gap-2 sm:grid-cols-2">
                {others.map((u) => (
                  <button type="button" key={u.id} onClick={() => setRecipientId(u.id)}
                    className={`flex items-center gap-3 rounded-xl border-2 p-3 text-left transition ${recipientId === u.id ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200 hover:border-slate-300'}`}>
                    <Avatar name={u.name} color={u.color} />
                    <div className="min-w-0"><div className="truncate font-semibold text-slate-900">{u.name}</div><div className="truncate text-xs text-slate-500">{u.role} · @{u.username}</div></div>
                  </button>
                ))}
              </div>
            )}
            <p className="mt-3 text-xs text-slate-500">Need someone who isn&apos;t listed? <Link href="/people" className="font-medium text-emerald-700 hover:underline">Create an account for them</Link>.</p>
          </Section>

          <Section n={4} title="Keep it private?">
            <button type="button" onClick={() => setPriv(!priv)}
              className={`flex w-full items-center gap-4 rounded-xl border-2 p-4 text-left transition ${priv ? 'border-violet-400 bg-violet-50' : 'border-slate-200 hover:border-slate-300'}`}>
              <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${priv ? 'bg-violet-600 text-white' : 'bg-slate-100 text-slate-500'}`}>{priv ? <Lock className="h-5 w-5" /> : <Unlock className="h-5 w-5" />}</span>
              <span className="flex-1">
                <span className="block font-semibold text-slate-900">{priv ? `Private — stored encrypted, only you and ${recipient?.name ?? 'the recipient'} can open it` : 'Normal — anyone with the link can view it on VeriTrust'}</span>
                <span className="block text-sm text-slate-500">{priv ? 'VeriTrust stores the content encrypted (AES-256). The Word file can only be downloaded by you two.' : 'Turn on for confidential documents.'}</span>
              </span>
              <span className={`relative h-7 w-12 shrink-0 rounded-full transition ${priv ? 'bg-violet-600' : 'bg-slate-300'}`}>
                <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${priv ? 'left-6' : 'left-1'}`} />
              </span>
            </button>
          </Section>

          {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
          <button type="submit" disabled={submitting || !ready} className={`${btn.primary} w-full py-3.5 text-base`}>
            {submitting ? <Spinner /> : <FileSignature className="h-5 w-5" />} Protect & send{recipient ? ` to ${recipient.name}` : ''}
          </button>
        </form>

        <aside className="lg:col-span-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:sticky lg:top-24">
            <h2 className="font-bold text-slate-900">What VeriTrust will do</h2>
            <p className="mt-1 text-sm text-slate-500">Real values, recalculated as you type.</p>
            {!preview ? <div className="py-8 text-center text-sm text-slate-400">{ready ? <Spinner /> : 'Fill in the form to see a preview.'}</div> : (
              <>
                <ol className="mt-5 space-y-4">
                  <Happen icon="📄" title="Fingerprint every paragraph" text={`The Word file's ${preview.wordSeal.paragraphs} paragraphs each get a unique fingerprint, so any edited, added or deleted line can be pinpointed.`} value={`Protection ID ${preview.wordSeal.sealId}`} />
                  {preview.encryption && <Happen icon="🔒" title="Encrypt the content" text={`Scramble it with a brand-new key, then lock that key for ${recipient?.name} and for you.`} value={`${preview.encryption.ciphertextBytes} bytes encrypted`} />}
                  <Happen icon="🧮" title="Take a fingerprint of the record" text="One short code for the whole document. Change one letter and it changes completely." value={shortHash(preview.sha256)} />
                  <Happen icon="✍️" title={`Sign with ${myName}'s key`} text="Only your private key can make this signature." value={`${preview.signature.slice(0, 20)}…`} />
                  <Happen icon="🗂️" title="Save a protected backup" text="Kept as version 1, which can never be edited." value="version 1" />
                </ol>
                <Technical label="Show the real cryptography">
                  <HashBox label="SHA-256 of the record" value={preview.sha256} />
                  <HashBox label={`Signature · ${preview.sigAlg}`} value={preview.signature} />
                  <HashBox label="HMAC-SHA256 stamp" value={preview.hmac} />
                  {preview.encryption && (
                    <>
                      <HashBox label="AES-256 key (demo only, never stored)" value={preview.encryption.aesKeyHex} />
                      <HashBox label={`Recipient key copy · ${preview.encryption.keyWrap}`} value={preview.encryption.wrappedKey} />
                      <HashBox label="Encrypted data (AES-256-GCM)" value={preview.encryption.ciphertextPreview} />
                    </>
                  )}
                </Technical>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="mb-4 flex items-center gap-3 font-bold text-slate-900"><span className="grid h-7 w-7 place-items-center rounded-full bg-slate-900 text-xs text-white">{n}</span>{title}</h2>
      {children}
    </section>
  );
}

function Choice({ active, onClick, icon: Icon, title, text }: { active: boolean; onClick: () => void; icon: React.ElementType; title: string; text: string }) {
  return (
    <button type="button" onClick={onClick} className={`rounded-xl border-2 p-4 text-left transition ${active ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200 hover:border-slate-300'}`}>
      <Icon className={`h-6 w-6 ${active ? 'text-emerald-600' : 'text-slate-400'}`} />
      <div className="mt-2 font-semibold text-slate-900">{title}</div>
      <div className="mt-0.5 text-sm text-slate-500">{text}</div>
    </button>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>{children}</label>;
}

function Happen({ icon, title, text, value }: { icon: string; title: string; text: string; value: string }) {
  return (
    <li className="flex gap-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-50 text-lg">{icon}</span>
      <div className="min-w-0">
        <div className="text-sm font-semibold text-slate-900">{title}</div>
        <div className="text-sm text-slate-500">{text}</div>
        <div className="mt-1 truncate font-mono text-xs text-emerald-700">{value}</div>
      </div>
    </li>
  );
}

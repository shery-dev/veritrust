'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight, Download, FilePlus2, FileSearch, FileText, Inbox, Lock, PenLine, Send, ShieldAlert, ShieldCheck, Trash2, Upload,
} from 'lucide-react';
import { api, btn, fmtAmount, fmtDate, Spinner, StatusBadge } from '@/components/ui';
import EventKind from '@/components/EventKind';
import { useMe } from '@/components/useMe';
import type { dashboardState } from '@/explain to sir/documents';

type State = Awaited<ReturnType<typeof dashboardState>>;

export default function Home() {
  const { me, loading } = useMe();
  if (loading) return <div className="flex items-center gap-2 py-20 text-slate-500"><Spinner /> Loading…</div>;
  return me ? <Dashboard /> : <Landing />;
}

/* ================================================================== */
/* Logged out                                                          */
/* ================================================================== */

const FLOW = [
  { icon: PenLine, color: 'bg-emerald-100 text-emerald-700', title: '1. Protect it', text: 'Create an invoice, certificate or agreement — or upload your own Word file. VeriTrust protects it with your digital key.' },
  { icon: Download, color: 'bg-sky-100 text-sky-700', title: '2. Download & send', text: 'Download the protected Word file and send it by email, WhatsApp, USB — however you like.' },
  { icon: Upload, color: 'bg-amber-100 text-amber-700', title: '3. Upload to check', text: 'When a file comes back, upload it. VeriTrust tells you if it is genuine — or exactly what was changed.' },
];

function Landing() {
  return (
    <div className="space-y-16">
      <section className="pt-6 text-center">
        <span className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1 text-sm font-medium text-emerald-700">
          <ShieldCheck className="h-4 w-4" /> Tamper-evident Word documents
        </span>
        <h1 className="mx-auto mt-5 max-w-3xl text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
          Send Word documents that <span className="text-emerald-600">can&apos;t be secretly changed.</span>
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg text-slate-600">
          VeriTrust adds digital protection to your invoices, certificates and agreements. If anyone edits the file after you send it,
          VeriTrust shows exactly what they changed — and what the original said.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link href="/signup" className={btn.primary}>Create a free account <ArrowRight className="h-4 w-4" /></Link>
          <Link href="/login" className={btn.ghost}>Log in (demo accounts available)</Link>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {FLOW.map((s) => (
          <div key={s.title} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <span className={`grid h-12 w-12 place-items-center rounded-2xl ${s.color}`}><s.icon className="h-6 w-6" /></span>
            <h3 className="mt-4 text-lg font-bold text-slate-900">{s.title}</h3>
            <p className="mt-1 text-slate-600">{s.text}</p>
          </div>
        ))}
      </section>

      <section className="grid items-center gap-8 rounded-3xl border border-slate-200 bg-white p-8 shadow-sm md:grid-cols-2">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Got a protected file? Check it now.</h2>
          <p className="mt-2 text-slate-600">No account needed. Upload a Word file that was protected with VeriTrust and see instantly whether it is the real thing.</p>
          <Link href="/check" className={`${btn.primary} mt-5`}><FileSearch className="h-4 w-4" /> Check a file</Link>
        </div>
        <div className="space-y-3">
          <MiniResult ok title="Invoice INV-2026-0142.docx" text="Genuine — matches Alice Carter's protection" />
          <MiniResult title="Invoice INV-2026-0142 (edited).docx" text="Changed: Amount USD 1,500.00 → USD 9,500.00" />
        </div>
      </section>
    </div>
  );
}

function MiniResult({ ok, title, text }: { ok?: boolean; title: string; text: string }) {
  return (
    <div className={`flex items-center gap-3 rounded-2xl border p-4 ${ok ? 'border-emerald-200 bg-emerald-50' : 'border-rose-200 bg-rose-50'}`}>
      <span className={`grid h-10 w-10 place-items-center rounded-xl text-white ${ok ? 'bg-emerald-600' : 'bg-rose-600'}`}>{ok ? <ShieldCheck className="h-5 w-5" /> : <ShieldAlert className="h-5 w-5" />}</span>
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold text-slate-900">{title}</div>
        <div className={`text-sm ${ok ? 'text-emerald-700' : 'text-rose-700'}`}>{text}</div>
      </div>
    </div>
  );
}

/* ================================================================== */
/* Logged in                                                           */
/* ================================================================== */

function Dashboard() {
  const [state, setState] = useState<State | null>(null);
  const [tab, setTab] = useState<'received' | 'sent'>('received');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (pickInitialTab = false) => {
    const s = await api<State>('/api/state');
    setState(s);
    if (pickInitialTab && s.stats && s.stats.received === 0) setTab('sent');
  }, []);

  useEffect(() => { load(true).catch(() => {}); }, [load]);

  if (!state || !state.me) return <div className="flex items-center gap-2 py-20 text-slate-500"><Spinner /> Loading your documents…</div>;
  const docs = state.documents.filter((d) => d.direction === tab);
  const s = state.stats!;

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAllSent() {
    if (selected.size === docs.length) setSelected(new Set());
    else setSelected(new Set(docs.map((d) => d.id)));
  }

  async function deleteOne(id: string, title: string) {
    if (!confirm(`Permanently delete "${title}" (${id}) and all its versions from the database? This cannot be undone.`)) return;
    setDeleting(id); setError(null);
    try {
      await api(`/api/documents/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setSelected((prev) => { const next = new Set(prev); next.delete(id); return next; });
      await load(false);
    } catch (e) { setError((e as Error).message); } finally { setDeleting(null); }
  }

  async function deleteSelected() {
    const ids = [...selected];
    if (ids.length === 0) return;
    if (!confirm(`Permanently delete ${ids.length} selected document${ids.length > 1 ? 's' : ''} and all their versions from the database? This cannot be undone.`)) return;
    setDeleting('bulk'); setError(null);
    try {
      await api('/api/documents/delete', { body: { ids } });
      setSelected(new Set());
      await load(false);
    } catch (e) { setError((e as Error).message); } finally { setDeleting(null); }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-slate-500">Welcome back,</p>
          <h1 className="text-3xl font-bold text-slate-900">{state.me.name}</h1>
        </div>
        <div className="flex gap-2">
          <Link href="/check" className={btn.ghost}><FileSearch className="h-4 w-4" /> Check a file</Link>
          <Link href="/create" className={btn.primary}><FilePlus2 className="h-4 w-4" /> Protect a document</Link>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <Stat label="Received" value={s.received} icon={Inbox} />
        <Stat label="Sent" value={s.sent} icon={Send} />
        <Stat label="Verified" value={s.verified} icon={ShieldCheck} tone="ok" />
        <Stat label="Tamper alerts" value={s.tampered} icon={ShieldAlert} tone={s.tampered ? 'bad' : undefined} />
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}

      <section className="rounded-3xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-4">
          {(['received', 'sent'] as const).map((t) => (
            <button key={t} onClick={() => { setTab(t); setSelected(new Set()); }}
              className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold ${tab === t ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-100'}`}>
              {t === 'received' ? <Inbox className="h-4 w-4" /> : <Send className="h-4 w-4" />}
              {t === 'received' ? 'Sent to me' : 'Sent by me'}
              <span className={`rounded-full px-2 text-xs ${tab === t ? 'bg-white/20' : 'bg-slate-100'}`}>{t === 'received' ? s.received : s.sent}</span>
            </button>
          ))}
          {tab === 'sent' && docs.length > 0 && (
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <button onClick={toggleAllSent} className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100">
                {selected.size === docs.length ? 'Clear selection' : 'Select all'}
              </button>
              {selected.size > 0 && (
                <button onClick={deleteSelected} disabled={!!deleting} className={`${btn.danger} py-1.5 text-xs`}>
                  {deleting === 'bulk' ? <Spinner className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}
                  Delete selected ({selected.size})
                </button>
              )}
            </div>
          )}
        </div>
        {docs.length === 0 ? (
          <div className="p-10 text-center text-slate-500">
            <FileText className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-3">{tab === 'received' ? 'Nobody has sent you a document yet.' : 'You haven’t protected any documents yet.'}</p>
            {tab === 'sent' && <Link href="/create" className={`${btn.primary} mt-4`}><FilePlus2 className="h-4 w-4" /> Protect your first document</Link>}
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {docs.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-4 p-4 hover:bg-slate-50">
                {tab === 'sent' && (
                  <input type="checkbox" checked={selected.has(d.id)} onChange={() => toggleSelect(d.id)} aria-label={`Select ${d.title}`}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500" />
                )}
                <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${d.mode === 'confidential' ? 'bg-violet-100 text-violet-600' : 'bg-blue-50 text-blue-600'}`}>
                  {d.mode === 'confidential' ? <Lock className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
                </span>
                <Link href={`/verify/${d.id}`} className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-slate-900 hover:underline">{d.title}</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-slate-500">
                    <span>{tab === 'received' ? `From ${d.issuer}` : `To ${d.recipient}`}</span>·<span>{d.type}</span>·<span>v{d.version}</span>
                    {d.amount && <>·<span className="font-medium text-slate-700">{fmtAmount(d.amount, d.currency)}</span></>}
                  </div>
                  {d.status === 'TAMPERED' && d.tamperedFields.length > 0 && <div className="mt-1 text-xs font-medium text-rose-600">Record changed in database: {d.tamperedFields.join(', ')}</div>}
                </Link>
                <StatusBadge status={d.status} />
                <a href={`/api/documents/${d.id}/download`} className={`${btn.ghost} py-2`} title="Download protected Word file"><Download className="h-4 w-4" /> Word</a>
                {tab === 'sent' && (
                  <button onClick={() => deleteOne(d.id, d.title)} disabled={!!deleting} title="Delete document to free database space"
                    className="inline-flex items-center justify-center rounded-xl border border-rose-200 bg-white p-2 text-rose-600 hover:bg-rose-50 disabled:opacity-50">
                    {deleting === d.id ? <Spinner className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {state.events.length > 0 && (
        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-bold text-slate-900">Recent activity</h2>
          <ul className="mt-4 space-y-3">
            {state.events.slice(0, 8).map((e) => (
              <li key={e.id} className="flex gap-3 text-sm">
                <EventKind kind={e.kind} />
                <div className="min-w-0 flex-1">
                  <span className={e.kind === 'check' && e.message.includes('TAMPERED') ? 'text-rose-700' : 'text-slate-700'}>{e.message}</span>
                  {e.docId && <Link href={`/verify/${e.docId}`} className="ml-2 font-mono text-xs text-slate-400 hover:underline">{e.docId}</Link>}
                </div>
                <span className="shrink-0 text-xs text-slate-400">{fmtDate(e.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Stat({ label, value, icon: Icon, tone }: { label: string; value: number; icon: React.ElementType; tone?: 'ok' | 'bad' }) {
  return (
    <div className={`rounded-2xl border bg-white p-5 shadow-sm ${tone === 'bad' ? 'border-rose-300' : 'border-slate-200'}`}>
      <div className="flex items-center gap-2 text-sm text-slate-500"><Icon className={`h-4 w-4 ${tone === 'bad' ? 'text-rose-500' : tone === 'ok' ? 'text-emerald-500' : 'text-slate-400'}`} /> {label}</div>
      <div className={`mt-1 text-3xl font-bold ${tone === 'bad' ? 'text-rose-600' : 'text-slate-900'}`}>{value}</div>
    </div>
  );
}


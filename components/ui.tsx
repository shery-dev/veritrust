'use client';
import { useState } from 'react';
import { Check, CheckCircle2, ChevronDown, Copy, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';

export async function api<T = any>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? (init?.body !== undefined ? 'POST' : 'GET'),
    headers: init?.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

/** Green "VERIFIED" or red "TAMPERED" badge. */
export function StatusBadge({ status, size = 'sm' }: { status: 'VERIFIED' | 'TAMPERED' | string; size?: 'sm' | 'lg' }) {
  const ok = status === 'VERIFIED';
  const Icon = ok ? ShieldCheck : ShieldAlert;
  const sz = size === 'lg' ? 'px-3 py-1.5 text-sm gap-2' : 'px-2.5 py-1 text-xs gap-1';
  return (
    <span className={`inline-flex items-center rounded-full font-bold tracking-wide ${sz} ${ok ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
      <Icon className={size === 'lg' ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
      {ok ? 'VERIFIED' : 'TAMPERED'}
    </span>
  );
}

export function Card({
  title, icon: Icon, children, className = '', actions, subtitle,
}: {
  title?: React.ReactNode; icon?: React.ElementType; children: React.ReactNode; className?: string; actions?: React.ReactNode; subtitle?: React.ReactNode;
}) {
  return (
    <section className={`rounded-2xl border border-slate-200 bg-white shadow-sm ${className}`}>
      {(title || actions) && (
        <div className="flex items-start gap-3 px-5 pt-5">
          {Icon && <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-600"><Icon className="h-5 w-5" /></span>}
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-slate-900">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

/** Collapsible "technical details" section, closed by default. */
export function Technical({ children, label = 'Show technical details', defaultOpen = false }: { children: React.ReactNode; label?: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="mt-3">
      <button type="button" onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-800">
        <ChevronDown className={`h-4 w-4 transition ${open ? 'rotate-180' : ''}`} /> {open ? 'Hide technical details' : label}
      </button>
      {open && <div className="fadein mt-3 space-y-3">{children}</div>}
    </div>
  );
}

export function CopyButton({ text, label }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      title="Copy"
      onClick={() => {
        navigator.clipboard?.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1200);
      }}
      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
    >
      {done ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
      {done ? 'Copied' : label}
    </button>
  );
}

export function HashBox({ label, value, tone = 'neutral', copy = true }: { label: string; value: string | null | undefined; tone?: 'neutral' | 'ok' | 'bad'; copy?: boolean }) {
  const ring = tone === 'ok' ? 'border-emerald-200 bg-emerald-50' : tone === 'bad' ? 'border-rose-200 bg-rose-50' : 'border-slate-200 bg-slate-50';
  return (
    <div className={`rounded-lg border p-2.5 ${ring}`}>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</span>
        {copy && value && <CopyButton text={value} />}
      </div>
      <div className={`hash ${tone === 'bad' ? 'text-rose-700' : tone === 'ok' ? 'text-emerald-800' : 'text-slate-700'}`}>{value ?? '—'}</div>
    </div>
  );
}

export function CheckRow({ ok, label, detail }: { ok: boolean; label: React.ReactNode; detail?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 py-1.5">
      {ok ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" /> : <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />}
      <div className="min-w-0">
        <div className={`text-sm font-medium ${ok ? 'text-slate-800' : 'text-rose-700'}`}>{label}</div>
        {detail && <div className="text-xs text-slate-500">{detail}</div>}
      </div>
    </div>
  );
}

export function Pill({ children, tone = 'slate' }: { children: React.ReactNode; tone?: 'slate' | 'emerald' | 'sky' | 'violet' | 'amber' | 'rose' }) {
  const tones: Record<string, string> = {
    slate: 'bg-slate-100 text-slate-600',
    emerald: 'bg-emerald-100 text-emerald-700',
    sky: 'bg-sky-100 text-sky-700',
    violet: 'bg-violet-100 text-violet-700',
    amber: 'bg-amber-100 text-amber-700',
    rose: 'bg-rose-100 text-rose-700',
  };
  return <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>;
}

export const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';

export const shortFp = (fp: string | null | undefined, n = 8) => (fp ? fp.split(':').slice(0, n).join(':') + '…' : '—');
export const shortHash = (h: string | null | undefined) => (h ? `${h.slice(0, 10)}…${h.slice(-6)}` : '—');

export function fmtAmount(amount: string | null | undefined, currency: string | null | undefined) {
  if (!amount) return '—';
  const n = Number(amount);
  if (!Number.isFinite(n)) return `${currency ?? ''} ${amount}`.trim();
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'USD' }).format(n);
  } catch {
    return `${currency ?? ''} ${n.toFixed(2)}`.trim();
  }
}

export function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return <span className={`inline-block animate-spin rounded-full border-2 border-current border-r-transparent ${className}`} />;
}

export function Avatar({ name, color, size = 'md' }: { name: string; color?: string; size?: 'sm' | 'md' }) {
  const initials = name.split(' ').map((p) => p[0]).join('').slice(0, 2).toUpperCase();
  return (
    <span className={`grid shrink-0 place-items-center rounded-full font-bold text-white ${size === 'sm' ? 'h-7 w-7 text-[10px]' : 'h-10 w-10 text-sm'}`} style={{ background: color ?? '#64748b' }}>
      {initials}
    </span>
  );
}

export const btn = {
  primary: 'inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50',
  danger: 'inline-flex items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-rose-700 disabled:opacity-50',
  ghost: 'inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50',
};

export const input =
  'w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20';

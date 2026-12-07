'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FileSearch, RotateCcw, Search } from 'lucide-react';
import { api, btn, input, Spinner } from '@/components/ui';
import FileDrop, { type PickedFile } from '@/components/FileDrop';
import CheckResult, { type CheckResultData } from '@/components/CheckResult';

export default function CheckPage() {
  const router = useRouter();
  const [file, setFile] = useState<PickedFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CheckResultData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [id, setId] = useState('');

  async function check(f: PickedFile | null) {
    setFile(f);
    setResult(null); setError(null);
    if (!f) return;
    setBusy(true);
    try {
      const [r] = await Promise.all([api<CheckResultData>('/api/check', { body: { name: f.name, b64: f.b64 } }), new Promise((res) => setTimeout(res, 700))]);
      setResult(r);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div className="text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-emerald-100 text-emerald-600"><FileSearch className="h-7 w-7" /></span>
        <h1 className="mt-4 text-3xl font-bold text-slate-900">Check a Word file</h1>
        <p className="mx-auto mt-2 max-w-xl text-slate-600">
          Got a document back from someone? Upload the .docx file and VeriTrust will tell you if it&apos;s genuine — or exactly what was changed.
        </p>
      </div>

      {!result && (
        <div className="relative">
          <FileDrop value={file} onChange={check} maxBytes={10_000_000} title="Drop the Word file to check" hint="or click to choose a .docx file — nothing is changed or stored" />
          {busy && (
            <div className="absolute inset-0 grid place-items-center rounded-2xl bg-white/80 backdrop-blur-sm">
              <div className="flex items-center gap-3 text-slate-700"><Spinner className="h-5 w-5" /> Checking every paragraph against the protection record…</div>
            </div>
          )}
        </div>
      )}
      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}

      {result && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-slate-500">Checked file: <span className="font-medium text-slate-800">{result.fileName}</span></div>
            <button onClick={() => check(null)} className={btn.ghost}><RotateCcw className="h-4 w-4" /> Check another file</button>
          </div>
          <CheckResult r={result} />
        </>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="font-semibold text-slate-900">Have a document ID instead?</h2>
        <form onSubmit={(e) => { e.preventDefault(); const v = id.trim().split('/').pop(); if (v) router.push(`/verify/${encodeURIComponent(v)}`); }} className="mt-3 flex gap-2">
          <input className={`${input} font-mono`} placeholder="e.g. VS-INV-0142" value={id} onChange={(e) => setId(e.target.value)} />
          <button className={btn.ghost}><Search className="h-4 w-4" /> Look up</button>
        </form>
      </div>
    </div>
  );
}

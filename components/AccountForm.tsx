'use client';
import { useState } from 'react';
import { KeyRound, UserPlus } from 'lucide-react';
import { api, btn, input, Spinner } from './ui';

export interface CreatedUser { id: string; username: string; name: string }

/** Account form used both for "Sign up" and for "Add a person" (creating an account for someone else). */
export default function AccountForm({ forSomeoneElse = false, onCreated }: { forSomeoneElse?: boolean; onCreated: (u: CreatedUser, password: string) => void }) {
  const [f, setF] = useState({ name: '', username: '', role: '', password: '', keyAlgorithm: 'ECC-P256' as 'ECC-P256' | 'RSA-2048' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await api<{ user: CreatedUser }>('/api/auth/signup', { body: { ...f, forSomeoneElse } });
      onCreated(r.user, f.password);
      setF({ name: '', username: '', role: '', password: '', keyAlgorithm: 'ECC-P256' });
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block"><span className="mb-1.5 block text-sm font-medium text-slate-700">Full name</span>
          <input className={input} value={f.name} placeholder="e.g. Sara Ahmed" required
            onChange={(e) => setF((x) => ({ ...x, name: e.target.value, username: x.username || '' }))} /></label>
        <label className="block"><span className="mb-1.5 block text-sm font-medium text-slate-700">Username</span>
          <input className={input} value={f.username} placeholder="e.g. sara" required autoComplete="off"
            onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, '') })} /></label>
        <label className="block"><span className="mb-1.5 block text-sm font-medium text-slate-700">Job / role <span className="font-normal text-slate-400">(optional)</span></span>
          <input className={input} value={f.role} placeholder="e.g. Accountant" onChange={(e) => setF({ ...f, role: e.target.value })} /></label>
        <label className="block"><span className="mb-1.5 block text-sm font-medium text-slate-700">{forSomeoneElse ? 'Temporary password' : 'Password'}</span>
          <input type={forSomeoneElse ? 'text' : 'password'} className={input} value={f.password} placeholder="at least 6 characters" required minLength={6} autoComplete="new-password"
            onChange={(e) => setF({ ...f, password: e.target.value })} /></label>
      </div>
      <div>
        <span className="mb-1.5 flex items-center gap-1 text-sm font-medium text-slate-700"><KeyRound className="h-4 w-4 text-amber-500" /> Digital key type</span>
        <div className="grid grid-cols-2 gap-2">
          {([['ECC-P256', 'ECC P-256', 'Modern, small & fast (recommended)'], ['RSA-2048', 'RSA-2048', 'Classic, widely used']] as const).map(([v, t, d]) => (
            <button type="button" key={v} onClick={() => setF({ ...f, keyAlgorithm: v })}
              className={`rounded-xl border-2 p-3 text-left ${f.keyAlgorithm === v ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200 hover:border-slate-300'}`}>
              <div className="text-sm font-semibold text-slate-900">{t}</div>
              <div className="text-xs text-slate-500">{d}</div>
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-slate-400">A new keypair is generated for this account. It is used to protect documents and to open private documents.</p>
      </div>
      {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      <button className={`${btn.primary} w-full py-3`} disabled={busy}>{busy ? <Spinner /> : <UserPlus className="h-4 w-4" />} {forSomeoneElse ? 'Create their account' : 'Create my account'}</button>
    </form>
  );
}

'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { LogIn, ShieldCheck } from 'lucide-react';
import { api, Avatar, btn, input, Spinner } from '@/components/ui';
import { announceAuthChange } from '@/components/useMe';

const DEMO = [
  { username: 'alice', name: 'Alice Carter', role: 'Finance Officer', color: '#10b981' },
  { username: 'bob', name: 'Bob Mitchell', role: 'Auditor', color: '#0ea5e9' },
  { username: 'syed', name: 'Syed Hassan', role: 'Registrar / Admin', color: '#8b5cf6' },
];

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function login(u = username, p = password) {
    setBusy(true); setError(null);
    try {
      await api('/api/auth/login', { body: { username: u, password: p } });
      announceAuthChange();
      router.push('/');
      router.refresh();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  return (
    <div className="mx-auto grid max-w-4xl gap-8 md:grid-cols-2">
      <div className="rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-600 text-white"><ShieldCheck className="h-6 w-6" /></span>
        <h1 className="mt-4 text-2xl font-bold text-slate-900">Welcome back</h1>
        <p className="mt-1 text-slate-500">Log in to protect documents and see what was sent to you.</p>
        <form onSubmit={(e) => { e.preventDefault(); login(); }} className="mt-6 space-y-4">
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-slate-700">Username</span>
            <input className={input} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus required /></label>
          <label className="block">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-sm font-medium text-slate-700">Password</span>
              <Link href="/forgot-password" className="text-xs font-medium text-emerald-700 hover:underline">Forgot password?</Link>
            </div>
            <input type="password" className={input} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
          </label>
          {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
          <button className={`${btn.primary} w-full py-3`} disabled={busy}>{busy ? <Spinner /> : <LogIn className="h-4 w-4" />} Log in</button>
        </form>
        <p className="mt-5 text-center text-sm text-slate-500">New here? <Link href="/signup" className="font-semibold text-emerald-700 hover:underline">Create an account</Link></p>
      </div>

      <div className="rounded-3xl border border-dashed border-slate-300 bg-slate-50 p-8">
        <h2 className="font-bold text-slate-900">Demo accounts</h2>
        <p className="mt-1 text-sm text-slate-500">Click one to log in instantly. Password for all: <span className="rounded bg-white px-1.5 py-0.5 font-mono text-slate-800">demo1234</span></p>
        <div className="mt-5 space-y-3">
          {DEMO.map((d) => (
            <button key={d.username} disabled={busy} onClick={() => login(d.username, 'demo1234')}
              className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-emerald-400 hover:shadow-sm">
              <Avatar name={d.name} color={d.color} />
              <div className="flex-1">
                <div className="font-semibold text-slate-900">{d.name}</div>
                <div className="text-sm text-slate-500">{d.role} · @{d.username}</div>
              </div>
              <LogIn className="h-4 w-4 text-slate-400" />
            </button>
          ))}
        </div>
        <p className="mt-5 text-xs text-slate-400">Tip for the demo: Alice sends documents to Bob. Log in as Bob in a private/incognito window to play the recipient.</p>
      </div>
    </div>
  );
}

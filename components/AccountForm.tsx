'use client';
import { useState } from 'react';
import { ArrowLeft, KeyRound, Mail, RefreshCw, ShieldCheck, UserPlus } from 'lucide-react';
import { api, btn, input, Spinner } from './ui';

export interface CreatedUser { id: string; username: string; name: string }

/** Account form used both for OTP-verified "Sign up" and direct "Add a person" (`forSomeoneElse`). */
export default function AccountForm({ forSomeoneElse = false, onCreated }: { forSomeoneElse?: boolean; onCreated: (u: CreatedUser, password: string) => void }) {
  const [f, setF] = useState({ name: '', username: '', email: '', role: '', password: '', keyAlgorithm: 'ECC-P256' as 'ECC-P256' | 'RSA-2048' });
  const [step, setStep] = useState<'form' | 'otp'>('form');
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submitForm(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setInfo(null);
    try {
      if (forSomeoneElse) {
        const r = await api<{ user: CreatedUser }>('/api/auth/signup', { body: { ...f, forSomeoneElse: true } });
        onCreated(r.user, f.password);
        setF({ name: '', username: '', email: '', role: '', password: '', keyAlgorithm: 'ECC-P256' });
      } else {
        await api('/api/auth/otp/request', { body: { purpose: 'signup', ...f } });
        setOtp('');
        setStep('otp');
        setInfo(`We sent a 6-digit verification code to ${f.email.trim().toLowerCase()}.`);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submitOtp(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await api<{ user: CreatedUser }>('/api/auth/otp/verify-signup', { body: { email: f.email, otp } });
      onCreated(r.user, f.password);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  async function resendOtp() {
    setResending(true); setError(null); setInfo(null);
    try {
      await api('/api/auth/otp/request', { body: { purpose: 'signup', ...f } });
      setInfo(`A new 6-digit verification code was sent to ${f.email.trim().toLowerCase()}.`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setResending(false);
    }
  }

  if (step === 'otp' && !forSomeoneElse) {
    return (
      <form onSubmit={submitOtp} className="space-y-4">
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <div className="flex items-center gap-2 font-semibold"><Mail className="h-4 w-4 text-emerald-600" /> Check your email</div>
          <p className="mt-1 text-emerald-800">{info ?? `Enter the 6-digit code sent to ${f.email.trim().toLowerCase()}.`}</p>
        </div>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">6-digit verification code</span>
          <input className={`${input} text-center font-mono text-2xl tracking-[0.4em]`} value={otp} inputMode="numeric" maxLength={6} placeholder="123456" autoFocus required
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        </label>
        {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        <button className={`${btn.primary} w-full py-3`} disabled={busy || otp.length !== 6}>
          {busy ? <Spinner /> : <ShieldCheck className="h-4 w-4" />} Verify &amp; create account
        </button>
        <div className="flex items-center justify-between text-xs text-slate-500">
          <button type="button" onClick={() => { setStep('form'); setError(null); setInfo(null); }} className="inline-flex items-center gap-1 hover:text-slate-900">
            <ArrowLeft className="h-3.5 w-3.5" /> Edit details
          </button>
          <button type="button" disabled={resending} onClick={resendOtp} className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline disabled:opacity-50">
            <RefreshCw className={`h-3.5 w-3.5 ${resending ? 'animate-spin' : ''}`} /> Resend code
          </button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={submitForm} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block"><span className="mb-1.5 block text-sm font-medium text-slate-700">Full name</span>
          <input className={input} value={f.name} placeholder="e.g. Sara Ahmed" required
            onChange={(e) => setF((x) => ({ ...x, name: e.target.value, username: x.username || '' }))} /></label>
        <label className="block"><span className="mb-1.5 block text-sm font-medium text-slate-700">Username</span>
          <input className={input} value={f.username} placeholder="e.g. sara" required autoComplete="off"
            onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, '') })} /></label>
        <label className="block sm:col-span-2">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">
            Email {forSomeoneElse ? <span className="font-normal text-slate-400">(optional — needed for password reset)</span> : <span className="font-normal text-slate-400">(we&apos;ll send a 6-digit OTP)</span>}
          </span>
          <input type="email" className={input} value={f.email} placeholder="e.g. sara@example.com" required={!forSomeoneElse} autoComplete="email"
            onChange={(e) => setF({ ...f, email: e.target.value })} />
        </label>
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
      <button className={`${btn.primary} w-full py-3`} disabled={busy}>
        {busy ? <Spinner /> : forSomeoneElse ? <UserPlus className="h-4 w-4" /> : <Mail className="h-4 w-4" />}
        {forSomeoneElse ? 'Create their account' : 'Send verification code'}
      </button>
    </form>
  );
}

'use client';
import Link from 'next/link';
import { useState } from 'react';
import { ArrowLeft, CheckCircle2, KeyRound, Mail, RefreshCw, ShieldCheck } from 'lucide-react';
import { api, btn, input, Spinner } from '@/components/ui';

export default function ForgotPasswordPage() {
  const [step, setStep] = useState<'email' | 'reset' | 'done'>('email');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function requestCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setInfo(null);
    try {
      const r = await api<{ message: string }>('/api/auth/otp/request', { body: { purpose: 'reset', email } });
      setInfo(r.message);
      setOtp('');
      setStep('reset');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submitReset(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await api('/api/auth/forgot-password', { body: { email, otp, newPassword } });
      setStep('done');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function resendCode() {
    setResending(true); setError(null);
    try {
      const r = await api<{ message: string }>('/api/auth/otp/request', { body: { purpose: 'reset', email } });
      setInfo(r.message);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setResending(false);
    }
  }

  return (
    <div className="mx-auto max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-600 text-white">
        {step === 'done' ? <CheckCircle2 className="h-6 w-6" /> : <KeyRound className="h-6 w-6" />}
      </span>
      <h1 className="mt-4 text-2xl font-bold text-slate-900">
        {step === 'done' ? 'Password updated' : 'Reset your password'}
      </h1>

      {step === 'email' && (
        <>
          <p className="mt-1 text-sm text-slate-500">Enter your account email address and we&apos;ll send a 6-digit verification code.</p>
          <form onSubmit={requestCode} className="mt-6 space-y-4">
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Email address</span>
              <input type="email" className={input} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" autoFocus required />
            </label>
            {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
            <button className={`${btn.primary} w-full py-3`} disabled={busy}>
              {busy ? <Spinner /> : <Mail className="h-4 w-4" />} Send reset code
            </button>
          </form>
          <p className="mt-4 text-xs text-slate-400">Demo accounts (alice, bob, syed) do not use email — use <span className="font-mono text-slate-600">demo1234</span> on the login page.</p>
        </>
      )}

      {step === 'reset' && (
        <>
          <p className="mt-1 text-sm text-slate-600">{info}</p>
          <form onSubmit={submitReset} className="mt-5 space-y-4">
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">6-digit verification code</span>
              <input className={`${input} text-center font-mono text-2xl tracking-[0.4em]`} value={otp} inputMode="numeric" maxLength={6} placeholder="123456" autoFocus required
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">New password</span>
              <input type="password" className={input} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={6} placeholder="at least 6 characters" autoComplete="new-password" required />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Confirm new password</span>
              <input type="password" className={input} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} minLength={6} placeholder="repeat new password" autoComplete="new-password" required />
            </label>
            {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
            <button className={`${btn.primary} w-full py-3`} disabled={busy || otp.length !== 6}>
              {busy ? <Spinner /> : <ShieldCheck className="h-4 w-4" />} Reset password
            </button>
            <div className="flex items-center justify-between text-xs text-slate-500">
              <button type="button" onClick={() => { setStep('email'); setError(null); }} className="inline-flex items-center gap-1 hover:text-slate-900">
                <ArrowLeft className="h-3.5 w-3.5" /> Change email
              </button>
              <button type="button" disabled={resending} onClick={resendCode} className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline disabled:opacity-50">
                <RefreshCw className={`h-3.5 w-3.5 ${resending ? 'animate-spin' : ''}`} /> Resend code
              </button>
            </div>
          </form>
        </>
      )}

      {step === 'done' && (
        <div className="mt-4 space-y-5">
          <p className="text-sm text-slate-600">Your password has been reset and any old sessions were signed out. You can now log in with your new password.</p>
          <Link href="/login" className={`${btn.primary} w-full py-3`}>Go to login</Link>
        </div>
      )}

      {step !== 'done' && (
        <p className="mt-5 text-center text-sm text-slate-500">
          Remembered your password? <Link href="/login" className="font-semibold text-emerald-700 hover:underline">Log in</Link>
        </p>
      )}
    </div>
  );
}

'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CheckCircle2, KeyRound, LogIn, Settings, ShieldAlert, Trash2 } from 'lucide-react';
import { api, Avatar, btn, input, Spinner } from '@/components/ui';
import { announceAuthChange, useMe } from '@/components/useMe';

export default function SettingsPage() {
  const router = useRouter();
  const { me, loading } = useMe();

  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwDone, setPwDone] = useState(false);

  const [delPassword, setDelPassword] = useState('');
  const [delBusy, setDelBusy] = useState(false);
  const [delError, setDelError] = useState<string | null>(null);

  if (loading) return <div className="flex items-center gap-2 py-20 text-slate-500"><Spinner /> Loading…</div>;
  if (!me) {
    return (
      <div className="mx-auto max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <LogIn className="mx-auto h-10 w-10 text-slate-400" />
        <h1 className="mt-3 text-xl font-bold text-slate-900">Log in to manage account settings</h1>
        <Link href="/login" className={`${btn.primary} mt-5`}>Log in</Link>
      </div>
    );
  }

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError(null); setPwDone(false);
    if (newPassword !== confirmPassword) {
      setPwError('New passwords do not match.');
      return;
    }
    setPwBusy(true);
    try {
      await api('/api/auth/change-password', { body: { oldPassword, newPassword } });
      setOldPassword(''); setNewPassword(''); setConfirmPassword('');
      setPwDone(true);
    } catch (err) {
      setPwError((err as Error).message);
    } finally {
      setPwBusy(false);
    }
  }

  async function submitDelete(e: React.FormEvent) {
    e.preventDefault();
    setDelError(null);
    if (!confirm(`Permanently delete your account (@${me!.username}), your keypairs, and all documents you sent? This frees database space and cannot be undone.`)) return;
    setDelBusy(true);
    try {
      await api('/api/auth/delete-account', { body: { password: delPassword } });
      announceAuthChange();
      router.push('/');
      router.refresh();
    } catch (err) {
      setDelError((err as Error).message);
      setDelBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <div className="flex items-center gap-4">
        <Avatar name={me.name} color={me.color} />
        <div>
          <h1 className="flex items-center gap-2 text-3xl font-bold text-slate-900"><Settings className="h-7 w-7 text-slate-400" /> Account settings</h1>
          <p className="text-sm text-slate-500">{me.name} · {me.role} · @{me.username} · {me.email ? me.email : 'Demo account (no email)'}</p>
        </div>
      </div>

      {/* Change password */}
      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-emerald-600" />
          <h2 className="text-lg font-bold text-slate-900">Change password</h2>
        </div>
        <p className="mt-1 text-sm text-slate-500">Enter your current password to verify your identity, then choose a new password (at least 6 characters). Other active sessions will be signed out.</p>

        <form onSubmit={submitPassword} className="mt-5 space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Current password</span>
            <input type="password" className={input} value={oldPassword} onChange={(e) => setOldPassword(e.target.value)} autoComplete="current-password" required />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">New password</span>
              <input type="password" className={input} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={6} autoComplete="new-password" required />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Confirm new password</span>
              <input type="password" className={input} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} minLength={6} autoComplete="new-password" required />
            </label>
          </div>
          {pwError && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{pwError}</p>}
          {pwDone && (
            <p className="pop flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Password updated successfully.
            </p>
          )}
          <button type="submit" disabled={pwBusy} className={btn.primary}>
            {pwBusy ? <Spinner /> : <KeyRound className="h-4 w-4" />} Update password
          </button>
        </form>
      </section>

      {/* Delete account */}
      <section className="rounded-3xl border border-rose-200 bg-rose-50/40 p-6 shadow-sm">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-rose-600" />
          <h2 className="text-lg font-bold text-rose-900">Delete account</h2>
        </div>
        <p className="mt-1 text-sm text-rose-800">
          Permanently deletes your account (<b>@{me.username}</b>), your keypairs in the Key Vault, active sessions, and all documents you protected/sent to free database space. This cannot be undone.
        </p>

        <form onSubmit={submitDelete} className="mt-5 space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-rose-900">Confirm with your current password</span>
            <input type="password" className={input} value={delPassword} onChange={(e) => setDelPassword(e.target.value)} placeholder="Enter your password to delete account" autoComplete="current-password" required />
          </label>
          {delError && <p className="rounded-xl bg-rose-100 px-3 py-2 text-sm text-rose-800">{delError}</p>}
          <button type="submit" disabled={delBusy} className={btn.danger}>
            {delBusy ? <Spinner /> : <Trash2 className="h-4 w-4" />} Permanently delete account
          </button>
        </form>
      </section>
    </div>
  );
}

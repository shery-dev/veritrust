'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, LogIn, RotateCcw, UserPlus, Users } from 'lucide-react';
import { api, Avatar, btn, CopyButton, fmtDate, Pill, Spinner, Technical } from '@/components/ui';
import AccountForm from '@/components/AccountForm';
import { announceAuthChange, useMe } from '@/components/useMe';
import type { dashboardState } from '@/explain to sir/documents';

type State = Awaited<ReturnType<typeof dashboardState>>;

export default function PeoplePage() {
  const { me, loading } = useMe();
  const [state, setState] = useState<State | null>(null);
  const [created, setCreated] = useState<{ name: string; username: string; password: string } | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => setState(await api<State>('/api/state')), []);
  useEffect(() => { if (me) load().catch(() => {}); }, [me, load]);

  async function newKey(algorithm: 'ECC-P256' | 'RSA-2048') {
    setBusy(algorithm);
    try { await api('/api/keys', { body: { algorithm } }); await load(); } finally { setBusy(null); }
  }
  async function reset() {
    if (!confirm('Reset ALL demo data? Every account and document is deleted and the 3 demo accounts are recreated. You will be logged out.')) return;
    setBusy('reset');
    try { await api('/api/reset', { body: {} }); announceAuthChange(); window.location.href = '/login'; } finally { setBusy(null); }
  }

  if (loading) return <div className="flex items-center gap-2 py-20 text-slate-500"><Spinner /> Loading…</div>;
  if (!me) {
    return (
      <div className="mx-auto max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <LogIn className="mx-auto h-10 w-10 text-slate-400" />
        <h1 className="mt-3 text-xl font-bold text-slate-900">Log in to see people</h1>
        <Link href="/login" className={`${btn.primary} mt-5`}>Log in</Link>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-3xl font-bold text-slate-900"><Users className="h-7 w-7 text-slate-400" /> People</h1>
          <p className="mt-1 text-slate-600">Everyone who can send and receive protected documents. Each person has their own digital key.</p>
        </div>
        <button onClick={() => { setShowAdd((s) => !s); setCreated(null); }} className={btn.primary}><UserPlus className="h-4 w-4" /> Add a person</button>
      </div>

      {showAdd && (
        <div className="pop rounded-3xl border border-emerald-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-bold text-slate-900">Create an account for someone</h2>
          <p className="mt-1 text-sm text-slate-500">Give them the username and temporary password so they can log in. You stay logged in as {me.name}.</p>
          <div className="mt-5">
            <AccountForm forSomeoneElse onCreated={(u, password) => { setCreated({ name: u.name, username: u.username, password }); setShowAdd(false); load(); }} />
          </div>
        </div>
      )}

      {created && (
        <div className="pop flex flex-wrap items-center gap-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
          <CheckCircle2 className="h-8 w-8 text-emerald-600" />
          <div className="flex-1">
            <div className="font-semibold text-emerald-900">Account created for {created.name}</div>
            <div className="text-sm text-emerald-800">Username <b className="font-mono">{created.username}</b> · Temporary password <b className="font-mono">{created.password}</b></div>
          </div>
          <CopyButton text={`VeriTrust login — username: ${created.username}, password: ${created.password}`} label="Copy login details" />
        </div>
      )}

      {!state ? <Spinner /> : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {state.users.map((u) => {
            const k = 'activeKey' in u ? u.activeKey : null;
            const isMe = u.id === me.id;
            return (
              <div key={u.id} className={`rounded-2xl border bg-white p-5 shadow-sm ${isMe ? 'border-emerald-300' : 'border-slate-200'}`}>
                <div className="flex items-center gap-3">
                  <Avatar name={u.name} color={u.color} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 font-semibold text-slate-900">{u.name} {isMe && <Pill tone="emerald">You</Pill>}</div>
                    <div className="truncate text-sm text-slate-500">{u.role} · @{u.username}</div>
                  </div>
                </div>
                {k && (
                  <div className="mt-4 flex items-center gap-2 text-sm text-slate-600">
                    <KeyRound className="h-4 w-4 text-amber-500" /> <Pill tone={k.algorithm === 'ECC-P256' ? 'emerald' : 'sky'}>{k.algorithm === 'ECC-P256' ? 'ECC P-256' : 'RSA-2048'}</Pill>
                    <span className="text-xs text-slate-400">joined {fmtDate(u.createdAt).split(',')[0]}</span>
                  </div>
                )}
                <Technical label="Show key details">
                  {k && (
                    <>
                      <div className="text-xs text-slate-500">Public key fingerprint (SHA-256) — this is how VeriTrust verifies {isMe ? 'your' : 'their'} signature:</div>
                      <div className="hash rounded-lg bg-slate-50 p-2 text-[11px] text-slate-700">{k.fingerprint}</div>
                      <pre className="hash max-h-28 overflow-auto rounded-lg bg-slate-50 p-2 text-[10px] text-slate-600">{k.publicPem}</pre>
                      <div className="text-xs text-slate-500">Signs with {k.signatureAlgorithm}. {('keyCount' in u ? u.keyCount : 1)} key(s) in total — older keys are kept so old documents still verify.</div>
                      {isMe && (
                        <div className="flex gap-2">
                          {(['ECC-P256', 'RSA-2048'] as const).map((alg) => (
                            <button key={alg} disabled={!!busy} onClick={() => newKey(alg)} className={`${btn.ghost} flex-1 px-2 py-1.5 text-xs`}>
                              {busy === alg ? <Spinner className="h-3 w-3" /> : <KeyRound className="h-3 w-3" />} New {alg === 'ECC-P256' ? 'ECC' : 'RSA'} key
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </Technical>
              </div>
            );
          })}
        </div>
      )}

      <div className="text-center">
        <button onClick={reset} disabled={busy === 'reset'} className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-slate-700">
          {busy === 'reset' ? <Spinner className="h-3 w-3" /> : <RotateCcw className="h-3.5 w-3.5" />} Reset all demo data
        </button>
      </div>
    </div>
  );
}

'use client';
import Link from 'next/link';
import { ArrowRight, Clock, Download, FileQuestion, Minus, Pencil, Plus, ShieldAlert, ShieldCheck } from 'lucide-react';
import { btn, CheckRow, fmtDate, Pill, Technical } from './ui';
import type { verifyUploadedFile } from '@/explain to sir/fileverify';

export type CheckResultData = Awaited<ReturnType<typeof verifyUploadedFile>>;

const LOOK = {
  GENUINE: { box: 'border-emerald-200 bg-emerald-50', icon: ShieldCheck, iconBg: 'bg-emerald-600', title: 'This file is genuine', text: 'text-emerald-900', badge: 'bg-emerald-100 text-emerald-700', label: 'VERIFIED' },
  TAMPERED: { box: 'border-rose-300 bg-rose-50 shake', icon: ShieldAlert, iconBg: 'bg-rose-600', title: 'This file was changed', text: 'text-rose-900', badge: 'bg-rose-100 text-rose-700', label: 'TAMPERED' },
  OUTDATED: { box: 'border-amber-300 bg-amber-50', icon: Clock, iconBg: 'bg-amber-500', title: 'Genuine, but an older version', text: 'text-amber-900', badge: 'bg-amber-100 text-amber-800', label: 'OUTDATED' },
  UNPROTECTED: { box: 'border-slate-300 bg-slate-50', icon: FileQuestion, iconBg: 'bg-slate-500', title: 'No VeriTrust protection found', text: 'text-slate-900', badge: 'bg-slate-200 text-slate-700', label: 'UNPROTECTED' },
  UNKNOWN: { box: 'border-slate-300 bg-slate-50', icon: FileQuestion, iconBg: 'bg-slate-500', title: 'Document not found', text: 'text-slate-900', badge: 'bg-slate-200 text-slate-700', label: 'UNKNOWN' },
} as const;

export default function CheckResult({ r }: { r: CheckResultData }) {
  const look = LOOK[r.status];
  const Icon = look.icon;
  const full = 'document' in r ? r : null;

  return (
    <div className="space-y-5">
      <div className={`pop rounded-3xl border-2 p-6 ${look.box}`}>
        <div className="flex flex-wrap items-center gap-5">
          <span className={`grid h-16 w-16 shrink-0 place-items-center rounded-2xl text-white ${look.iconBg}`}><Icon className="h-9 w-9" /></span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className={`text-2xl font-extrabold ${look.text}`}>{look.title}</h2>
              <span className={`rounded-full px-3 py-1 text-sm font-bold ${look.badge}`}>{look.label}</span>
            </div>
            <p className={`mt-1 ${look.text} opacity-90`}>
              {!full && 'message' in r ? r.message : null}
              {full && r.status === 'GENUINE' && <>Every word matches what <b>{full.signer.name}</b> protected. Nobody has changed this file.</>}
              {full && r.status === 'OUTDATED' && <>This file matches version {full.version} exactly, but <b>{full.signer.name}</b> has since issued version {full.latestVersion}. Ask for the latest file.</>}
              {full && r.status === 'TAMPERED' && (full.changes.length
                ? <>Someone edited this file after <b>{full.signer.name}</b> protected it. {full.changes.length} change{full.changes.length > 1 ? 's' : ''} found:</>
                : <>The file no longer matches {full.signer.name}&apos;s digital protection.</>)}
            </p>
          </div>
        </div>
      </div>

      {full && full.changes.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="font-bold text-slate-900">What was changed</h3>
          {!full.originalVisible && (
            <p className="mt-1 text-sm text-slate-500">This is a private document, so the original wording is only shown to its sender and recipient (log in as one of them to see it).</p>
          )}
          <ul className="mt-4 space-y-3">
            {full.changes.map((c, i) => (
              <li key={i} className="fadein rounded-xl border border-slate-200 p-4" style={{ animationDelay: `${i * 60}ms` }}>
                <div className="flex items-center gap-2">
                  {c.kind === 'changed' && <Pill tone="amber"><Pencil className="h-3 w-3" /> Changed</Pill>}
                  {c.kind === 'added' && <Pill tone="rose"><Plus className="h-3 w-3" /> Added</Pill>}
                  {c.kind === 'removed' && <Pill tone="rose"><Minus className="h-3 w-3" /> Removed</Pill>}
                  <span className="font-semibold text-slate-800">{c.label}</span>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {c.kind !== 'added' && (
                    <div className="rounded-lg bg-emerald-50 p-3">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Original (protected)</div>
                      <div className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{c.before ?? <span className="italic text-slate-400">hidden — private document</span>}</div>
                    </div>
                  )}
                  {c.kind !== 'removed' && (
                    <div className={`rounded-lg bg-rose-50 p-3 ${c.kind === 'added' ? 'sm:col-span-2' : ''}`}>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-rose-700">{c.kind === 'added' ? 'Text that was added' : 'Now says'}</div>
                      <div className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{c.after}</div>
                    </div>
                  )}
                  {c.kind === 'removed' && (
                    <div className="rounded-lg bg-rose-50 p-3">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-rose-700">Now</div>
                      <div className="mt-1 text-sm italic text-rose-700">deleted from the file</div>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {full && (
        <div className="grid gap-5 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="font-bold text-slate-900">About this document</h3>
            <dl className="mt-3 space-y-2 text-sm">
              <Row k="Title" v={full.document.title} />
              <Row k="Type" v={full.document.type} />
              <Row k="From" v={full.document.issuer} />
              <Row k="To" v={full.document.recipient} />
              <Row k="Protected on" v={fmtDate(full.document.issuedAt)} />
              <Row k="Version" v={`${full.version} of ${full.latestVersion}`} />
              <Row k="Document ID" v={full.docId} mono />
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href={`/verify/${full.docId}`} className={btn.ghost}>Open document page <ArrowRight className="h-4 w-4" /></Link>
              {full.canDownloadGenuine && (r.status !== 'GENUINE') && (
                <a href={`/api/documents/${full.docId}/download`} className={btn.primary}><Download className="h-4 w-4" /> Get the genuine file</a>
              )}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="font-bold text-slate-900">Checks performed</h3>
            <div className="mt-2">
              <CheckRow ok={full.checks.sealFound} label={full.checks.sealFound ? 'VeriTrust protection data found in the file' : 'Hidden protection data missing (found the ID in the visible mark)'} />
              <CheckRow ok={full.checks.signatureValid} label={full.checks.signatureValid ? `${full.signer.name}'s digital signature matches the file` : `${full.signer.name}'s digital signature does NOT match this file`} detail={full.signer.sigAlg} />
              <CheckRow ok={full.checks.paragraphsUnchanged === full.checks.paragraphsSigned && full.paragraphsInFile === full.checks.paragraphsSigned}
                label={`${full.checks.paragraphsUnchanged} of ${full.checks.paragraphsSigned} protected paragraphs unchanged`} detail={`${full.paragraphsInFile} paragraphs in the uploaded file`} />
              <CheckRow ok={full.checks.recordIntact} label="VeriTrust's saved copy of this version is intact" />
            </div>
            <Technical>
              <p className="text-xs text-slate-500">
                Each paragraph of the file is fingerprinted with HMAC-SHA256 (server key + per-document salt). The issuer&apos;s
                {' '}{full.signer.sigAlg} signature covers the ordered list of fingerprints. VeriTrust recomputed the fingerprints from your file,
                verified the signature against the issuer&apos;s registered public key, and used a longest-common-subsequence diff to locate changes.
              </p>
              <p className="text-xs text-slate-500">Signer key fingerprint: <span className="font-mono">{full.signer.fingerprint}</span></p>
              {full.checks.sealIdMatch === false && <p className="text-xs text-rose-600">The Protection ID inside the file does not match this version.</p>}
            </Technical>
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ k, v, mono }: { k: string; v: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-slate-400">{k}</dt>
      <dd className={`text-right text-slate-800 ${mono ? 'font-mono text-xs' : 'font-medium'}`}>{v}</dd>
    </div>
  );
}

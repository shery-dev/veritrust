import Link from 'next/link';
import { ArrowRight, EyeOff, Fingerprint, Hash, RotateCcw } from 'lucide-react';

export const metadata = { title: 'How VeriTrust works' };

const pillars = [
  {
    icon: EyeOff, color: 'bg-violet-100 text-violet-700', goal: 'Confidentiality', question: 'Can only the right person read it?',
    plain: 'Private documents are scrambled with a brand-new random key. That key is then locked with the recipient’s public key, so only their private key can unlock it.',
    analogy: 'Like putting a letter in a safe, then posting the safe’s key inside an envelope only the recipient can open.',
    tech: ['AES-256-GCM encrypts the data', 'RSA-OAEP (or ECIES for ECC keys) locks the AES key', 'Weeks 5, 12, 13'],
  },
  {
    icon: Hash, color: 'bg-sky-100 text-sky-700', goal: 'Integrity', question: 'Has anything been changed?',
    plain: 'VeriTrust turns the whole document into a short "fingerprint". Change even one letter and the fingerprint is completely different. A secret server stamp catches edits made outside VeriTrust.',
    analogy: 'Like a tamper-evident sticker on a medicine bottle.',
    tech: ['SHA-256 hash of the document', 'HMAC-SHA256 stamp with a server secret', 'Week 6'],
  },
  {
    icon: Fingerprint, color: 'bg-emerald-100 text-emerald-700', goal: 'Authenticity', question: 'Who really sent it?',
    plain: 'The sender signs the fingerprint with their private key. Anyone can check the signature with their public key, but nobody else can make it. So the sender can’t deny sending it either.',
    analogy: 'Like a handwritten signature that is impossible to forge.',
    tech: ['ECDSA on NIST P-256, or RSA-PSS on RSA-2048', 'Public keys trusted by their registered fingerprint (no certificates)', 'Weeks 12, 13'],
  },
  {
    icon: RotateCcw, color: 'bg-amber-100 text-amber-700', goal: 'Recovery', question: 'Can we get the original back?',
    plain: 'Every official version is saved as a protected backup that can’t be edited. If a document is tampered with, VeriTrust checks the backup’s protection and puts it back.',
    analogy: 'Like keeping signed photocopies in a locked filing cabinet.',
    tech: ['Append-only signed snapshots (v1, v2, …)', 'Database triggers block edits to backups', 'Backup is re-verified before restore'],
  },
];

const attacks = [
  ['Open the Word file and change the amount', 'That paragraph’s fingerprint no longer matches the signed list, so VeriTrust shows the original and the edited text'],
  ['Add, delete or reorder paragraphs in Word', 'Each one is listed as added, removed or changed'],
  ['Remove the visible mark or hidden properties', 'The file reads as unprotected, so it can’t pass as genuine'],
  ['Hand over an old version that was later updated', 'Reported as an older version, with a link to the current one'],
  ['Change the amount in the database', 'Fingerprint, signature and stamp all fail'],
  ['Change it and recalculate the fingerprint', 'Signature still fails, because the hacker doesn’t have the sender’s private key'],
  ['Change it and make a fake signature with their own key', 'The key doesn’t match the sender’s registered key'],
  ['Scramble the locked (encrypted) data', 'Fingerprint fails, and the data refuses to unlock'],
  ['Someone else tries to unlock a private document', 'Their key doesn’t fit, so it stays locked'],
];

export default function AboutCrypto() {
  return (
    <div className="space-y-14">
      <section className="text-center">
        <h1 className="text-4xl font-extrabold tracking-tight text-slate-900">How VeriTrust works</h1>
        <p className="mx-auto mt-4 max-w-2xl text-lg text-slate-600">
          Documents get forged and edited all the time. VeriTrust uses four security ideas together to answer four simple questions.
        </p>
      </section>

      <section className="grid gap-5 md:grid-cols-2">
        {pillars.map((p) => (
          <div key={p.goal} className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <span className={`grid h-12 w-12 place-items-center rounded-2xl ${p.color}`}><p.icon className="h-6 w-6" /></span>
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-slate-400">{p.goal}</div>
                <h2 className="text-lg font-bold text-slate-900">{p.question}</h2>
              </div>
            </div>
            <p className="mt-4 text-slate-700">{p.plain}</p>
            <p className="mt-3 rounded-xl bg-slate-50 px-4 py-3 text-sm italic text-slate-600">💡 {p.analogy}</p>
            <div className="mt-4 flex flex-wrap gap-1.5">
              {p.tech.map((t) => <span key={t} className="rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-600">{t}</span>)}
            </div>
          </div>
        ))}
      </section>

      <section>
        <h2 className="text-center text-2xl font-bold text-slate-900">What happens when you protect a document</h2>
        <div className="mt-6 grid gap-3 md:grid-cols-5">
          {[
            ['📝', 'Write', 'Fill in the document'],
            ['🔒', 'Lock', 'Encrypt the details (private mode only)'],
            ['🧮', 'Fingerprint', 'Calculate the SHA-256 hash'],
            ['✍️', 'Protect', 'Sign it with the sender’s private key'],
            ['🗂️', 'Back up', 'Store version 1 as a protected backup'],
          ].map(([e, t, d], i) => (
            <div key={t} className="relative rounded-2xl border border-slate-200 bg-white p-5 text-center shadow-sm">
              <div className="text-3xl">{e}</div>
              <div className="mt-2 font-bold text-slate-900">{i + 1}. {t}</div>
              <div className="mt-1 text-sm text-slate-500">{d}</div>
            </div>
          ))}
        </div>
        <p className="mt-4 text-center text-sm text-slate-500">
          To check a document, VeriTrust repeats the fingerprint step on what&apos;s stored now and verifies the signature with the sender&apos;s public key.
        </p>
      </section>

      <section>
        <h2 className="text-center text-2xl font-bold text-slate-900">Every attack gets caught</h2>
        <div className="mx-auto mt-6 max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          {attacks.map(([a, d]) => (
            <div key={a} className="grid gap-1 border-b border-slate-100 px-5 py-4 last:border-0 sm:grid-cols-2 sm:gap-6">
              <div className="font-medium text-slate-900">🦹 {a}</div>
              <div className="text-sm text-emerald-700">✓ {d}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        <Faq q="Why not just use the fingerprint?" a="Anyone who edits the document can also recalculate a fingerprint. Protecting it requires the sender's private key, which the hacker doesn't have." />
        <Faq q="Why lock with two keys?" a="Public-key locks are slow and can only hold small data. So a fast AES key scrambles the document, and the public key only locks that small AES key." />
        <Faq q="No certificates?" a="Right — they're outside this course. Instead, each person's public key is registered with its fingerprint, and signatures must match that exact key." />
      </section>

      <div className="text-center">
        <Link href="/#demo" className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 font-semibold text-white hover:bg-emerald-700">
          Try the interactive demo <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}

function Faq({ q, a }: { q: string; a: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="font-bold text-slate-900">{q}</div>
      <p className="mt-2 text-sm text-slate-600">{a}</p>
    </div>
  );
}

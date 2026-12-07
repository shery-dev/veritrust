'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import AccountForm from '@/components/AccountForm';
import { announceAuthChange } from '@/components/useMe';

export default function SignupPage() {
  const router = useRouter();
  return (
    <div className="mx-auto max-w-xl rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-600 text-white"><ShieldCheck className="h-6 w-6" /></span>
      <h1 className="mt-4 text-2xl font-bold text-slate-900">Create your account</h1>
      <p className="mt-1 text-slate-500">You&apos;ll get your own digital key, so you can protect documents and receive private ones.</p>
      <div className="mt-6">
        <AccountForm onCreated={() => { announceAuthChange(); router.push('/'); router.refresh(); }} />
      </div>
      <p className="mt-5 text-center text-sm text-slate-500">Already have an account? <Link href="/login" className="font-semibold text-emerald-700 hover:underline">Log in</Link></p>
    </div>
  );
}

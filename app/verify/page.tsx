import { redirect } from 'next/navigation';

/** Checking now happens on /check (upload a file or enter an ID). */
export default function VerifyIndex() {
  redirect('/check');
}

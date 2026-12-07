import { cookies } from 'next/headers';
import { resetDatabase } from '@/lib/db';
import { SESSION_COOKIE } from '@/lib/auth';
import { handle, requireUser } from '@/lib/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Wipe the SQLite file and re-seed the demo accounts and documents. Everyone is logged out. */
export async function POST() {
  return handle(async () => {
    await requireUser();
    await resetDatabase();
    (await cookies()).delete(SESSION_COOKIE);
    return { ok: true };
  });
}

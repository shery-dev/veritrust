import { cookies } from 'next/headers';
import { deleteAccount } from '@/lib/documents';
import { SESSION_COOKIE } from '@/lib/auth';
import { body, handle, requireUser } from '@/lib/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Permanently delete the logged-in user's account, keys, sessions, and sent documents. */
export async function POST(req: Request) {
  return handle(async () => {
    const me = await requireUser();
    const { password } = await body<{ password: string }>(req);
    const res = await deleteAccount(me, password ?? '');
    (await cookies()).delete(SESSION_COOKIE);
    return res;
  });
}

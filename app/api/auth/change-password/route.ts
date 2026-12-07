import { changePassword } from '@/lib/documents';
import { startSession } from '@/lib/auth';
import { body, handle, requireUser } from '@/lib/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Change the logged-in user's password after verifying their current password. */
export async function POST(req: Request) {
  return handle(async () => {
    const me = await requireUser();
    const { oldPassword, newPassword } = await body<{ oldPassword: string; newPassword: string }>(req);
    const res = await changePassword(me, oldPassword ?? '', newPassword ?? '');
    await startSession(me.id);
    return res;
  });
}

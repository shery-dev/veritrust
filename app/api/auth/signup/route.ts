import { publicUser } from '@/explain to sir/documents';
import { createAccount } from '@/lib/accounts';
import { currentUser } from '@/lib/auth';
import { AppError } from '@/lib/errors';
import { body, handle } from '@/lib/http';
import type { KeyAlgorithm } from '@/explain to sir/crypto';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Admin/member creation of an account for someone else (`forSomeoneElse: true`).
 * Public self-signup uses `/api/auth/otp/request` + `/api/auth/otp/verify-signup` so email is verified.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const b = await body<{ username: string; name: string; role?: string; email?: string; password: string; keyAlgorithm?: KeyAlgorithm; forSomeoneElse?: boolean }>(req);
    const me = await currentUser();
    const forOther = !!(b.forSomeoneElse && me);
    if (!forOther) {
      throw new AppError('Please verify your email with an OTP code to create an account.', 400);
    }
    const user = await createAccount({ ...b, createdBy: me!.id });
    return { user: publicUser(user), loggedIn: false };
  });
}

import { createAccount, publicUser } from '@/lib/documents';
import { currentUser, startSession } from '@/lib/auth';
import { body, handle } from '@/lib/http';
import type { KeyAlgorithm } from '@/lib/crypto';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Create an account (with its own fresh keypair).
 * - Not logged in: signs up and logs in as the new user.
 * - Logged in with forSomeoneElse: creates an account for another person and stays logged in as yourself.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const b = await body<{ username: string; name: string; role?: string; password: string; keyAlgorithm?: KeyAlgorithm; forSomeoneElse?: boolean }>(req);
    const me = await currentUser();
    const forOther = !!(b.forSomeoneElse && me);
    const user = await createAccount({ ...b, createdBy: forOther ? me!.id : null });
    if (!forOther) await startSession(user.id);
    return { user: publicUser(user), loggedIn: !forOther };
  });
}

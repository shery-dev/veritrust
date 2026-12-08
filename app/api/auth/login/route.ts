import { findUserByUsername, publicUser } from '@/explain to sir/documents';
import { startSession, verifyPassword } from '@/lib/auth';
import { AppError } from '@/lib/errors';
import { body, handle } from '@/lib/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request) {
  return handle(async () => {
    const { username, password } = await body<{ username: string; password: string }>(req);
    const user = await findUserByUsername(username ?? '');
    // Same message for unknown user and wrong password, so usernames can't be probed.
    if (!user || !verifyPassword(password ?? '', user.password_hash)) throw new AppError('Wrong username or password.', 401);
    await startSession(user.id);
    return { user: publicUser(user) };
  });
}

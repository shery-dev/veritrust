import { publicUser } from '@/explain to sir/documents';
import { verifySignupOtp } from '@/lib/accounts';
import { startSession } from '@/lib/auth';
import { body, handle } from '@/lib/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Verify the 6-digit email OTP, create the account & keypair, and log in. */
export async function POST(req: Request) {
  return handle(async () => {
    const { email, otp } = await body<{ email: string; otp: string }>(req);
    const user = await verifySignupOtp(email ?? '', otp ?? '');
    await startSession(user.id);
    return { user: publicUser(user), loggedIn: true };
  });
}

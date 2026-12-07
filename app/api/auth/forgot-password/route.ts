import { resetPasswordWithOtp } from '@/lib/documents';
import { body, handle } from '@/lib/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Verify the 6-digit email OTP and reset the user's password. */
export async function POST(req: Request) {
  return handle(async () => {
    const { email, otp, newPassword } = await body<{ email: string; otp: string; newPassword: string }>(req);
    return resetPasswordWithOtp(email ?? '', otp ?? '', newPassword ?? '');
  });
}

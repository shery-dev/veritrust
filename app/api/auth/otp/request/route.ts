import { requestPasswordResetOtp, requestSignupOtp } from '@/lib/accounts';
import { AppError } from '@/lib/errors';
import { body, handle } from '@/lib/http';
import type { KeyAlgorithm } from '@/explain to sir/crypto';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Send a 6-digit OTP via Brevo for either `signup` or `reset` (forgot password). */
export async function POST(req: Request) {
  return handle(async () => {
    const b = await body<{
      purpose: 'signup' | 'reset';
      email: string;
      username?: string;
      name?: string;
      role?: string;
      password?: string;
      keyAlgorithm?: KeyAlgorithm;
    }>(req);
    if (b.purpose === 'signup') {
      return requestSignupOtp({
        username: b.username ?? '',
        name: b.name ?? '',
        role: b.role,
        email: b.email ?? '',
        password: b.password ?? '',
        keyAlgorithm: b.keyAlgorithm,
      });
    }
    if (b.purpose === 'reset') {
      return requestPasswordResetOtp(b.email ?? '');
    }
    throw new AppError('Invalid OTP purpose.');
  });
}

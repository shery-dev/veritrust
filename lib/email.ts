/**
 * Transactional email sender via Brevo HTTP API (`POST https://api.brevo.com/v3/smtp/email`).
 * Requires `BREVO_API_KEY` and `BREVO_SENDER_EMAIL` environment variables.
 */
import { AppError } from './errors';

export type OtpPurpose = 'signup' | 'reset';

export function isBrevoConfigured(): boolean {
  return !!(process.env.BREVO_API_KEY?.trim() && process.env.BREVO_SENDER_EMAIL?.trim());
}

export async function sendOtpEmail(toEmail: string, toName: string, otp: string, purpose: OtpPurpose) {
  const apiKey = process.env.BREVO_API_KEY?.trim();
  const senderEmail = process.env.BREVO_SENDER_EMAIL?.trim();
  const senderName = process.env.BREVO_SENDER_NAME?.trim() || 'VeriTrust';

  if (!apiKey || !senderEmail) {
    throw new AppError('Email verification is not configured yet (missing BREVO_API_KEY or BREVO_SENDER_EMAIL).', 503);
  }

  const subject = purpose === 'signup'
    ? 'VeriTrust — Your signup verification code'
    : 'VeriTrust — Your password reset code';
  const heading = purpose === 'signup' ? 'Verify your email to join VeriTrust' : 'Reset your VeriTrust password';
  const intro = purpose === 'signup'
    ? 'Use this 6-digit verification code to finish creating your VeriTrust account:'
    : 'Use this 6-digit verification code to reset your VeriTrust password:';

  const htmlContent = `<!doctype html>
<html>
  <body style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f8fafc;padding:24px;color:#0f172a;">
    <div style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:28px;">
      <div style="font-size:18px;font-weight:700;color:#047857;">VeriTrust</div>
      <h1 style="font-size:20px;margin:14px 0 8px;">${heading}</h1>
      <p style="font-size:14px;color:#475569;line-height:1.5;margin:0 0 18px;">${intro}</p>
      <div style="font-size:32px;font-weight:800;letter-spacing:8px;text-align:center;background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0;border-radius:12px;padding:14px 18px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">
        ${otp}
      </div>
      <p style="font-size:12px;color:#64748b;margin:18px 0 0;">This code expires in 10 minutes. If you didn&apos;t request it, you can safely ignore this email.</p>
    </div>
  </body>
</html>`;

  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'api-key': apiKey,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      sender: { name: senderName, email: senderEmail },
      to: [{ email: toEmail, name: toName || toEmail }],
      subject,
      htmlContent,
    }),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => res.statusText);
    console.error('Brevo email error:', res.status, detail);
    throw new AppError('Could not send verification email right now. Please check Brevo sender settings.', 502);
  }
}

import { verifyUploadedFile } from '@/explain to sir/fileverify';
import { currentUser } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { AppError } from '@/lib/errors';
import { body, handle } from '@/lib/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Upload a Word file (base64) and find out whether it is genuine, changed, or an older version. */
export async function POST(req: Request) {
  return handle(async () => {
    await getDb();
    const { name, b64 } = await body<{ name: string; b64: string }>(req);
    if (!b64) throw new AppError('Please choose a file.');
    const bytes = Buffer.from(b64, 'base64');
    if (bytes.length > 10_000_000) throw new AppError('Files must be at most 10 MB.');
    return verifyUploadedFile(bytes, name || 'upload.docx', await currentUser());
  });
}

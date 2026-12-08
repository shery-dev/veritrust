import { verifySnapshot } from '@/explain to sir/documents';
import { handle, type Ctx } from '@/lib/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Independently re-verify one saved version (hash, signature, fingerprint pin, HMAC, Word seal). */
export async function GET(_req: Request, { params }: Ctx<{ id: string; version: string }>) {
  const { id, version } = await params;
  return handle(() => verifySnapshot(id, Number(version)));
}

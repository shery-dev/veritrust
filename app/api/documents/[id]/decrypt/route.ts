import { decryptDocument } from '@/explain to sir/documents';
import { handle, requireUser, type Ctx } from '@/lib/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Open a private document with YOUR key (works only for its sender and recipient). */
export async function POST(_req: Request, { params }: Ctx<{ id: string }>) {
  const { id } = await params;
  return handle(async () => decryptDocument(id, await requireUser()));
}

import { deleteDocument, getDocumentDetail } from '@/explain to sir/documents';
import { currentUser } from '@/lib/auth';
import { handle, requireUser, type Ctx } from '@/lib/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Document + fresh verification result + version history + activity. Private details stay encrypted. */
export async function GET(_req: Request, { params }: Ctx<{ id: string }>) {
  const { id } = await params;
  return handle(async () => getDocumentDetail(decodeURIComponent(id), await currentUser()));
}

/** Permanently delete a document and all its snapshots/events to free database space (sender only). */
export async function DELETE(_req: Request, { params }: Ctx<{ id: string }>) {
  const { id } = await params;
  return handle(async () => deleteDocument(decodeURIComponent(id), await requireUser()));
}

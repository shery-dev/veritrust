import { getDocumentDetail } from '@/lib/documents';
import { currentUser } from '@/lib/auth';
import { handle, type Ctx } from '@/lib/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Document + fresh verification result + version history + activity. Private details stay encrypted. */
export async function GET(_req: Request, { params }: Ctx<{ id: string }>) {
  const { id } = await params;
  return handle(async () => getDocumentDetail(decodeURIComponent(id), await currentUser()));
}

import { deleteDocuments } from '@/explain to sir/documents';
import { body, handle, requireUser } from '@/lib/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Permanently delete multiple documents belonging to the logged-in sender to free database space. */
export async function POST(req: Request) {
  return handle(async () => {
    const me = await requireUser();
    const { ids } = await body<{ ids: string[] }>(req);
    return deleteDocuments(Array.isArray(ids) ? ids : [], me);
  });
}

import { restoreSnapshot } from '@/explain to sir/documents';
import { body, handle, requireUser, type Ctx } from '@/lib/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Re-verify a signed version and, only if it is intact, roll the record back to it (sender only). */
export async function POST(req: Request, { params }: Ctx<{ id: string }>) {
  const { id } = await params;
  return handle(async () => {
    const me = await requireUser();
    const { version } = await body<{ version: number }>(req);
    return restoreSnapshot(id, Number(version), me);
  });
}

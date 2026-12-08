import { dashboardState } from '@/explain to sir/documents';
import { currentUser } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { handle } from '@/lib/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  return handle(async () => {
    await getDb();
    return dashboardState(await currentUser());
  });
}

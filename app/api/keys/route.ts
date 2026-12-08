import { createKey, publicKeyView } from '@/explain to sir/documents';
import { body, handle, requireUser } from '@/lib/http';
import type { KeyAlgorithm } from '@/explain to sir/crypto';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Generate a fresh ECC P-256 or RSA-2048 keypair for YOURSELF (it becomes your active key). */
export async function POST(req: Request) {
  return handle(async () => {
    const me = await requireUser();
    const { algorithm } = await body<{ algorithm: KeyAlgorithm }>(req);
    return { key: publicKeyView(await createKey(me.id, algorithm)) };
  });
}

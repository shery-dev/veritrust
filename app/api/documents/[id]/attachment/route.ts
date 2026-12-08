import { getRow } from '@/explain to sir/documents';
import type { Ctx } from '@/lib/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Download the attachment of a public (non-encrypted) document. */
export async function GET(_req: Request, { params }: Ctx<{ id: string }>) {
  const { id } = await params;
  try {
    const row = await getRow(id);
    if (row.mode !== 'public' || !row.attachment_b64) return new Response('No public attachment', { status: 404 });
    return new Response(new Uint8Array(Buffer.from(row.attachment_b64, 'base64')), {
      headers: {
        'Content-Type': row.attachment_mime || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${(row.attachment_name || 'attachment').replace(/["\r\n]/g, '')}"`,
      },
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}

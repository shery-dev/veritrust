import { NextResponse } from 'next/server';
import { buildWordFile } from '@/explain to sir/documents';
import { currentUser } from '@/lib/auth';
import { AppError } from '@/lib/errors';
import { originOf, type Ctx } from '@/lib/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Download the sealed Word (.docx) file of a version (default: latest intact version). */
export async function GET(req: Request, { params }: Ctx<{ id: string }>) {
  const { id } = await params;
  const v = new URL(req.url).searchParams.get('version');
  try {
    const { bytes, filename, mime } = await buildWordFile(decodeURIComponent(id), v ? Number(v) : null, await currentUser(), originOf(req));
    return new Response(new Uint8Array(bytes), {
      headers: { 'Content-Type': mime, 'Content-Disposition': `attachment; filename="${filename}"`, 'Cache-Control': 'no-store' },
    });
  } catch (e) {
    const status = e instanceof AppError ? e.status : 500;
    if (status === 500) console.error(e);
    return NextResponse.json({ error: (e as Error).message }, { status });
  }
}

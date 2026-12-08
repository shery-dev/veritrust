import { issueDocument, prepareUpdate, type IssueInput } from '@/explain to sir/documents';
import { wordParagraphsFromInput } from '@/lib/wordinput';
import { body, handle, requireUser, type Ctx } from '@/lib/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Official update by the sender: re-sealed as version v+1 (old versions stay as signed backups). */
export async function POST(req: Request, { params }: Ctx<{ id: string }>) {
  const { id } = await params;
  return handle(async () => {
    const me = await requireUser();
    const { changes, note } = await body<{ changes: { title?: string; amount?: string; currency?: string; content?: string; attachment?: IssueInput['attachment'] }; note?: string }>(req);
    const { input, version } = await prepareUpdate(id, me, changes ?? {});
    const wordParagraphs = await wordParagraphsFromInput(input);
    return issueDocument(me.id, input, { persist: true, docId: id, version, note: note?.trim() || 'Official update', wordParagraphs });
  });
}

import { issueDocument, type IssueInput } from '@/explain to sir/documents';
import { wordParagraphsFromInput } from '@/lib/wordinput';
import { body, handle, requireUser } from '@/lib/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Run the full pipeline WITHOUT storing anything (live "What VeriSeal will do" panel). */
export async function POST(req: Request) {
  return handle(async () => {
    const me = await requireUser();
    const input = await body<IssueInput>(req);
    const wordParagraphs = await wordParagraphsFromInput(input);
    return issueDocument(me.id, input, { persist: false, docId: 'VS-PREVIEW', wordParagraphs });
  });
}

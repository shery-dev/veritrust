import { issueDocument, type IssueInput } from '@/explain to sir/documents';
import { wordParagraphsFromInput } from '@/lib/wordinput';
import { body, handle, requireUser } from '@/lib/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Seal a new document as the logged-in user. */
export async function POST(req: Request) {
  return handle(async () => {
    const me = await requireUser();
    const input = await body<IssueInput>(req);
    const wordParagraphs = await wordParagraphsFromInput(input);
    return issueDocument(me.id, input, { persist: true, wordParagraphs });
  });
}

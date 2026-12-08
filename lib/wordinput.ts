import type { IssueInput } from '../explain to sir/documents';
import { uploadedParagraphs } from './docx';
import { AppError } from './errors';

/** Paragraphs of an uploaded Word file (for "Protect my own Word file"); undefined for form documents. */
export async function wordParagraphsFromInput(input: IssueInput): Promise<string[] | undefined> {
  if (input.docType !== 'Word document') return undefined;
  if (!input.attachment) throw new AppError('Please choose a Word (.docx) file to protect.');
  if (!/\.docx$/i.test(input.attachment.name)) throw new AppError('Only Word .docx files can be protected (for an old .doc file, open it in Word and "Save As" .docx first).');
  try {
    return await uploadedParagraphs(Buffer.from(input.attachment.b64, 'base64'));
  } catch {
    throw new AppError('This does not look like a valid Word (.docx) file.');
  }
}

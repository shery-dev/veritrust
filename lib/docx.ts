/**
 * Word (.docx) support.
 *
 * A .docx file is a ZIP of XML parts. VeriSeal:
 *  - generates a professional-looking sealed .docx for form-based documents (invoice, certificate, agreement),
 *  - adds a seal to any .docx the user uploads,
 *  - reads the paragraphs back out of an uploaded .docx so they can be compared with what was signed.
 *
 * The seal has two parts:
 *  1. A visible "VeriSeal digital seal" block at the end of the document (a locked content control).
 *  2. Hidden custom document properties: VeriSeal.DocId, VeriSeal.Version, VeriSeal.SealId.
 * The seal block itself is excluded from the signed text, so the verification URL can differ per server.
 */
import JSZip from 'jszip';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const SEAL_TAG = 'veritrust-mark';
const LEGACY_SEAL_TAG = 'veriseal-seal';
export const SEAL_MARKER = 'VeriTrust digital protection';
const LEGACY_SEAL_MARKER = 'VeriSeal digital seal';
export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export interface SealInfo { docId: string; version: number; sealId: string; signerName: string; sigAlg: string; issuedAt: string; verifyUrl: string }

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s: string) =>
  s.replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Normalise a paragraph so that harmless formatting differences never count as a change. */
export function normalizeText(s: string): string {
  return s.normalize('NFC').replace(/[   ]/g, ' ').replace(/[​‌‍﻿]/g, '').replace(/\s+/g, ' ').trim();
}

/** Deterministic, locale-independent formatting (the same text must be produced at signing and at checking). */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function formatDateUTC(iso: string): string {
  const d = new Date(iso);
  if (isNaN(+d)) return iso;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
export function formatMoney(amount: string | null, currency: string | null): string {
  if (!amount) return '';
  const n = Number(amount);
  if (!Number.isFinite(n)) return `${currency ?? ''} ${amount}`.trim();
  const [int, dec] = Math.abs(n).toFixed(2).split('.');
  return `${n < 0 ? '-' : ''}${currency ? currency + ' ' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${dec}`;
}

/* ------------------------------------------------------------------ */
/* Reading paragraphs                                                  */
/* ------------------------------------------------------------------ */

export interface ExtractedParagraph { text: string; inSeal: boolean }

/**
 * Walk word/document.xml and return every paragraph's text in reading order
 * (body paragraphs and table cells). Tracked insertions count as text, tracked deletions do not.
 */
export function extractParagraphs(documentXml: string): ExtractedParagraph[] {
  const out: ExtractedParagraph[] = [];
  const sdtStack: { tag: string | null }[] = [];
  let inSdtPr = 0;
  let buf: string | null = null;
  let inText = false;
  const re = /<(\/?)([A-Za-z0-9_]+:[A-Za-z0-9_]+|[A-Za-z0-9_]+)((?:\s[^>]*?)?)(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(documentXml))) {
    const [, close, name, attrs, selfClose, text] = m;
    if (text !== undefined) {
      if (inText && buf !== null) buf += unesc(text);
      continue;
    }
    if (name === 'w:sdt') {
      if (close) sdtStack.pop(); else if (!selfClose) sdtStack.push({ tag: null });
    } else if (name === 'w:sdtPr') {
      if (close) inSdtPr--; else if (!selfClose) inSdtPr++;
    } else if (name === 'w:tag' && inSdtPr > 0 && sdtStack.length) {
      const v = /w:val="([^"]*)"/.exec(attrs);
      if (v) sdtStack[sdtStack.length - 1].tag = unesc(v[1]);
    } else if (name === 'w:p') {
      const inMark = sdtStack.some((s) => s.tag === SEAL_TAG || s.tag === LEGACY_SEAL_TAG);
      if (selfClose) out.push({ text: '', inSeal: inMark });
      else if (close) {
        if (buf !== null) out.push({ text: buf, inSeal: inMark });
        buf = null;
      } else buf = '';
    } else if (name === 'w:t') {
      inText = !close && !selfClose;
    } else if ((name === 'w:tab' || name === 'w:ptab') && buf !== null && !close) {
      buf += '\t';
    } else if ((name === 'w:br' || name === 'w:cr') && buf !== null && !close) {
      buf += '\n';
    }
  }
  // Fallback when an editor dropped the content control: everything from the marker paragraph onwards is the protection block.
  if (!out.some((p) => p.inSeal)) {
    const i = out.findIndex((p) => {
      const t = normalizeText(p.text);
      return t.startsWith(SEAL_MARKER) || t.startsWith(LEGACY_SEAL_MARKER);
    });
    if (i >= 0) for (let j = i; j < out.length; j++) out[j].inSeal = true;
  }
  return out;
}

/** The text that is signed: non-seal, non-empty, normalised paragraphs. */
export function contentParagraphs(paras: ExtractedParagraph[]): string[] {
  return paras.filter((p) => !p.inSeal).map((p) => normalizeText(p.text)).filter(Boolean);
}

export interface ReadDocx { paragraphs: ExtractedParagraph[]; content: string[]; sealText: string; props: Record<string, string> }

export async function readDocx(bytes: Buffer): Promise<ReadDocx> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new Error('This is not a valid Word (.docx) file.');
  }
  const docXml = await zip.file('word/document.xml')?.async('string');
  if (!docXml) throw new Error('This file has no Word document body (word/document.xml). Please upload a .docx file.');
  const paragraphs = extractParagraphs(docXml);
  const props: Record<string, string> = {};
  const custom = await zip.file('docProps/custom.xml')?.async('string');
  if (custom) {
    const re = /<property\b[^>]*\bname="([^"]+)"[^>]*>\s*<vt:[a-z0-9]+>([\s\S]*?)<\/vt:[a-z0-9]+>\s*<\/property>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(custom))) props[unesc(m[1])] = unesc(m[2]);
  }
  return {
    paragraphs,
    content: contentParagraphs(paragraphs),
    sealText: paragraphs.filter((p) => p.inSeal).map((p) => p.text).join('\n'),
    props,
  };
}

/* ------------------------------------------------------------------ */
/* Writing                                                             */
/* ------------------------------------------------------------------ */

interface RunStyle { bold?: boolean; size?: number; color?: string; italic?: boolean; caps?: boolean }
interface ParaStyle extends RunStyle { align?: 'left' | 'center' | 'right'; after?: number; before?: number; borderTop?: string; shade?: string }

function run(text: string, s: RunStyle = {}) {
  const rpr = [
    s.bold ? '<w:b/>' : '', s.italic ? '<w:i/>' : '', s.caps ? '<w:caps/>' : '',
    s.color ? `<w:color w:val="${s.color}"/>` : '', s.size ? `<w:sz w:val="${s.size}"/><w:szCs w:val="${s.size}"/>` : '',
  ].join('');
  return `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
}

function para(text: string, s: ParaStyle = {}) {
  const ppr = [
    s.borderTop ? `<w:pBdr><w:top w:val="single" w:sz="8" w:space="6" w:color="${s.borderTop}"/></w:pBdr>` : '',
    s.shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${s.shade}"/>` : '',
    `<w:spacing w:before="${s.before ?? 0}" w:after="${s.after ?? 120}"/>`,
    s.align ? `<w:jc w:val="${s.align === 'center' ? 'center' : s.align}"/>` : '',
  ].join('');
  return `<w:p><w:pPr>${ppr}</w:pPr>${text ? run(text, s) : ''}</w:p>`;
}

function table(rows: [string, string, RunStyle?][]) {
  const border = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>`;
  const cell = (w: number, content: string, fill?: string) =>
    `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}</w:tcPr>${content}</w:tc>`;
  return `<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders>
<w:tblCellMar><w:top w:w="90" w:type="dxa"/><w:left w:w="140" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/><w:right w:w="140" w:type="dxa"/></w:tblCellMar></w:tblPr>
<w:tblGrid><w:gridCol w:w="2400"/><w:gridCol w:w="6600"/></w:tblGrid>
${rows.map(([label, value, vs]) => `<w:tr>${cell(2400, para(label, { bold: true, color: '475569', after: 0 }), 'F1F5F9')}${cell(6600, para(value, { after: 0, ...vs }))}</w:tr>`).join('')}
</w:tbl>`;
}

function sealBlock(seal: SealInfo) {
  const paras = [
    para(SEAL_MARKER, { bold: true, color: '047857', size: 22, borderTop: '10B981', before: 360, after: 60 }),
    para(`Protected by ${seal.signerName} on ${formatDateUTC(seal.issuedAt)} with ${seal.sigAlg}.`, { size: 18, color: '475569', after: 40 }),
    para(`Document ID: ${seal.docId}   ·   Version ${seal.version}   ·   Protection ID: ${seal.sealId}`, { size: 18, color: '475569', after: 40 }),
    para(`Any change to this file will be detected. To check it, upload this file at ${seal.verifyUrl}`, { size: 18, color: '475569', italic: true, after: 0 }),
  ].join('');
  return `<w:sdt><w:sdtPr><w:alias w:val="${SEAL_MARKER}"/><w:tag w:val="${SEAL_TAG}"/><w:lock w:val="sdtContentLocked"/></w:sdtPr><w:sdtContent>${paras}</w:sdtContent></w:sdt>`;
}

const SECT_PR = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1300" w:right="1300" w:bottom="1300" w:left="1300" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>';

export interface FormFields {
  type: string; title: string; issuerName: string; issuerRole?: string; recipientName: string; issuedAt: string;
  currency: string | null; amount: string | null; content: string | null; docId: string; version: number;
}

/** Labels for each signed paragraph of a generated document, in order (used to describe changes). */
export function formBodyXml(f: FormFields): { xml: string; labels: string[] } {
  const labels: string[] = [];
  const parts: string[] = [];
  const add = (xml: string, label: string) => { parts.push(xml); labels.push(label); };

  add(para(f.type.toUpperCase(), { bold: true, size: 40, color: '047857', after: 40, caps: true }), 'Document type');
  add(para(f.title, { bold: true, size: 30, color: '0F172A', after: 240 }), 'Title');

  const rows: [string, string, RunStyle?][] = [
    ['From', f.issuerName], ['To', f.recipientName], ['Date', formatDateUTC(f.issuedAt)], ['Reference', `${f.docId} (version ${f.version})`],
  ];
  const rowLabels = ['From', 'To', 'Date', 'Reference'];
  const money = formatMoney(f.amount, f.currency);
  if (money) { rows.push([f.type === 'Agreement' ? 'Contract value' : 'Amount', money, { bold: true, size: 26 }]); rowLabels.push('Amount'); }
  parts.push(table(rows));
  for (const l of rowLabels) labels.push(`${l} (label)`, l);

  const lines = (f.content ?? '').split(/\r?\n/);
  if (lines.some((l) => l.trim())) {
    add(para('Details', { bold: true, size: 24, color: '0F172A', before: 300, after: 80 }), 'Details heading');
    for (const line of lines) {
      parts.push(para(line, { after: 60 }));
      if (normalizeText(line)) labels.push('Details');
    }
  }
  return { xml: parts.join('\n'), labels };
}

function documentXml(bodyInner: string) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W_NS}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>
${bodyInner}
${SECT_PR}
</w:body></w:document>`;
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/>
</Types>`;

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/>
</Relationships>`;

const DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${W_NS}">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:color w:val="1E293B"/></w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
</w:styles>`;

function coreXml(title: string, creator: string) {
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:title>${esc(title)}</dc:title><dc:creator>${esc(creator)}</dc:creator>
<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified>
</cp:coreProperties>`;
}

const FMTID = '{D5CDD505-2E9C-101B-9397-08002B2CF9AE}';
function sealProps(seal: SealInfo, startPid = 2) {
  const entries: [string, string][] = [['VeriTrust.DocId', seal.docId], ['VeriTrust.Version', String(seal.version)], ['VeriTrust.ProtectionId', seal.sealId]];
  return entries.map(([n, v], i) => `<property fmtid="${FMTID}" pid="${startPid + i}" name="${n}"><vt:lpwstr>${esc(v)}</vt:lpwstr></property>`).join('');
}
const CUSTOM_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">';

/** Build a brand-new sealed Word file for a form-based document. */
export async function buildFormDocx(f: FormFields, seal: SealInfo): Promise<Buffer> {
  const { xml } = formBodyXml(f);
  const zip = new JSZip();
  zip.file('[Content_Types].xml', CONTENT_TYPES);
  zip.file('_rels/.rels', ROOT_RELS);
  zip.file('word/_rels/document.xml.rels', DOC_RELS);
  zip.file('word/styles.xml', STYLES);
  zip.file('word/document.xml', documentXml(xml + '\n' + sealBlock(seal)));
  zip.file('docProps/core.xml', coreXml(f.title, f.issuerName));
  zip.file('docProps/custom.xml', `${CUSTOM_HEAD}${sealProps(seal)}</Properties>`);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/** The exact paragraphs (and their labels) that a generated form document contains - used at signing time. */
export function formParagraphs(f: FormFields): { content: string[]; labels: string[] } {
  const { xml, labels } = formBodyXml(f);
  const content = contentParagraphs(extractParagraphs(documentXml(xml)));
  if (content.length !== labels.length) throw new Error(`internal: paragraph/label mismatch (${content.length} vs ${labels.length})`);
  return { content, labels };
}

/** Remove any previous VeriTrust / VeriSeal protection block from a document.xml string. */
function stripSealBlock(docXml: string): string {
  let out = docXml;
  for (const tag of [SEAL_TAG, LEGACY_SEAL_TAG]) {
    for (;;) {
      const tagAt = out.indexOf(`w:val="${tag}"`);
      if (tagAt < 0) break;
      const start = out.lastIndexOf('<w:sdt>', tagAt);
      const end = out.indexOf('</w:sdt>', tagAt);
      if (start < 0 || end < 0) break;
      out = out.slice(0, start) + out.slice(end + '</w:sdt>'.length);
    }
  }
  return out;
}

/** The signed paragraphs of a user-uploaded Word file (ignoring any old seal). */
export async function uploadedParagraphs(bytes: Buffer): Promise<string[]> {
  const zip = await JSZip.loadAsync(bytes);
  const docXml = await zip.file('word/document.xml')?.async('string');
  if (!docXml) throw new Error('This file has no Word document body. Please upload a .docx file.');
  return contentParagraphs(extractParagraphs(stripSealBlock(docXml)));
}

/** Add (or replace) the VeriSeal seal on a user's own Word file, keeping everything else as-is. */
export async function sealUploadedDocx(bytes: Buffer, seal: SealInfo): Promise<Buffer> {
  const zip = await JSZip.loadAsync(bytes);
  let docXml = await zip.file('word/document.xml')!.async('string');
  docXml = stripSealBlock(docXml);
  const sectAt = docXml.lastIndexOf('<w:sectPr');
  const bodyEnd = docXml.lastIndexOf('</w:body>');
  // The body-level <w:sectPr> comes after the last paragraph/table; a section-break sectPr lives inside a paragraph.
  const lastBlock = Math.max(docXml.lastIndexOf('</w:p>'), docXml.lastIndexOf('</w:tbl>'), docXml.lastIndexOf('</w:sdt>'));
  const insertAt = sectAt > lastBlock ? sectAt : bodyEnd;
  docXml = docXml.slice(0, insertAt) + sealBlock(seal) + docXml.slice(insertAt);
  zip.file('word/document.xml', docXml);

  // Custom properties part
  const existing = await zip.file('docProps/custom.xml')?.async('string');
  if (existing) {
    const cleaned = existing.replace(/<property\b[^>]*name="(?:VeriTrust|VeriSeal)\.[^"]*"[^>]*>[\s\S]*?<\/property>/g, '');
    const pids = [...cleaned.matchAll(/pid="(\d+)"/g)].map((m) => Number(m[1]));
    const next = Math.max(1, ...pids) + 1;
    zip.file('docProps/custom.xml', cleaned.replace('</Properties>', `${sealProps(seal, next)}</Properties>`));
  } else {
    zip.file('docProps/custom.xml', `${CUSTOM_HEAD}${sealProps(seal)}</Properties>`);
    const ct = (await zip.file('[Content_Types].xml')!.async('string'));
    if (!ct.includes('/docProps/custom.xml')) {
      zip.file('[Content_Types].xml', ct.replace('</Types>', '<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/></Types>'));
    }
    const rels = (await zip.file('_rels/.rels')?.async('string')) ?? ROOT_RELS.replace(/<Relationship [^>]*custom-properties[^>]*\/>\n?/, '');
    if (!rels.includes('relationships/custom-properties')) {
      zip.file('_rels/.rels', rels.replace('</Relationships>', '<Relationship Id="rIdVeriTrust" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/></Relationships>'));
    }
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/** A small plain .docx (used by the self-test and demo seeding as a "user's own Word file"). */
export async function buildPlainDocx(paragraphs: string[], title = 'Document'): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', CONTENT_TYPES.replace(/<Override PartName="\/docProps\/custom\.xml"[^>]*\/>\n?/, ''));
  zip.file('_rels/.rels', ROOT_RELS.replace(/<Relationship Id="rId3"[^>]*\/>\n?/, ''));
  zip.file('word/_rels/document.xml.rels', DOC_RELS);
  zip.file('word/styles.xml', STYLES);
  zip.file('word/document.xml', documentXml(paragraphs.map((p, i) => para(p, i === 0 ? { bold: true, size: 32 } : {})).join('\n')));
  zip.file('docProps/core.xml', coreXml(title, 'VeriTrust user'));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

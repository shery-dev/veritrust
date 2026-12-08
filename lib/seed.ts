/**
 * First-run seeding: three demo accounts (password: demo1234) with real keypairs
 * and three realistic sealed documents, so the portal is ready to demo immediately.
 */
import { issueDocument, logEvent } from '../explain to sir/documents';
import { createAccount } from './accounts';

export const DEMO_PASSWORD = 'demo1234';

const daysAgo = (d: number, h = 10) => {
  const t = new Date();
  t.setUTCDate(t.getUTCDate() - d);
  t.setUTCHours(h, 0, 0, 0);
  return t.toISOString();
};

export async function seed() {
  await createAccount({ username: 'alice', name: 'Alice Carter', role: 'Finance Officer', password: DEMO_PASSWORD, keyAlgorithm: 'ECC-P256', createdAt: daysAgo(30) });
  await createAccount({ username: 'bob', name: 'Bob Mitchell', role: 'Auditor', password: DEMO_PASSWORD, keyAlgorithm: 'RSA-2048', createdAt: daysAgo(30) });
  await createAccount({ username: 'syed', name: 'Syed Hassan', role: 'Registrar / Admin', password: DEMO_PASSWORD, keyAlgorithm: 'RSA-2048', createdAt: daysAgo(30) });

  // 1) Public invoice, Alice -> Bob (ECDSA P-256)
  await issueDocument('alice', {
    recipientId: 'bob', docType: 'Invoice', mode: 'public',
    title: 'Invoice INV-2026-0142 — Penetration Test & Security Audit',
    currency: 'USD', amount: '1500.00',
    content: 'External network penetration test: USD 900.00\nWeb application security review: USD 450.00\nExecutive findings report: USD 150.00\nPayment terms: Net 15, by bank transfer to the account on file.',
  }, { persist: true, docId: 'VS-INV-0142', issuedAt: daysAgo(6), silent: true });

  // 2) Private agreement, Alice -> Bob (AES-256-GCM, key wrapped with RSA-OAEP for Bob and ECIES for Alice)
  await issueDocument('alice', {
    recipientId: 'bob', docType: 'Agreement', mode: 'confidential',
    title: 'Mutual NDA & Data Processing Agreement',
    currency: 'USD', amount: '48000.00',
    content: 'Clause 1: Both parties shall protect Confidential Information with at least AES-256 encryption at rest.\nClause 2: Annual contract value USD 48,000, invoiced quarterly.\nClause 3: Security breaches must be reported within 72 hours.\nClause 4: This agreement runs for 24 months.',
  }, { persist: true, docId: 'VS-AGR-0007', issuedAt: daysAgo(4), silent: true });

  // 3) Certificate with an official update (v2), Syed -> Alice (RSA-PSS)
  const cert = {
    recipientId: 'alice', docType: 'Certificate' as const, mode: 'public' as const,
    title: 'Certificate of Completion — Information Security (CS-4120)',
    content: 'This certifies that Alice Carter has completed CS-4120 Information Security.\nFinal grade: B+\nIssued by the Office of the Registrar.',
  };
  await issueDocument('syed', cert, { persist: true, docId: 'VS-CRT-2026', issuedAt: daysAgo(3), silent: true });
  await issueDocument('syed', { ...cert, content: 'This certifies that Alice Carter has completed CS-4120 Information Security with distinction.\nFinal grade: A- (corrected after re-marking)\nIssued by the Office of the Registrar.' },
    { persist: true, docId: 'VS-CRT-2026', version: 2, issuedAt: daysAgo(2), note: 'Grade corrected after re-marking', silent: true });

  await logEvent('VS-INV-0142', 'create', 'Alice Carter protected version 1 for Bob Mitchell');
  await logEvent('VS-AGR-0007', 'create', 'Alice Carter protected version 1 for Bob Mitchell (private)');
  await logEvent('VS-CRT-2026', 'create', 'Syed Hassan protected version 1 for Alice Carter');
  await logEvent('VS-CRT-2026', 'amend', 'Syed Hassan updated to version 2 — grade corrected after re-marking');
}

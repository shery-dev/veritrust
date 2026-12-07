// End-to-end self-test against a running VeriSeal server (npm start, then: npm run selftest).
// It does what a person would do: log in, download Word files, edit them OFFLINE (here: by
// editing the .docx XML with jszip, like Word would), upload them back and check the verdicts.
import JSZip from 'jszip';
import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function loadEnvLocal() {
  const p = path.join(process.cwd(), '.env.local');
  if (!fs.existsSync(p)) return {};
  return Object.fromEntries(
    fs.readFileSync(p, 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('#') && l.includes('='))
      .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]),
  );
}

async function runDbSql(sql, params = []) {
  const local = loadEnvLocal();
  const tursoUrl = process.env.TURSO_DATABASE_URL ?? local.TURSO_DATABASE_URL;
  const tursoToken = process.env.TURSO_AUTH_TOKEN ?? local.TURSO_AUTH_TOKEN;
  if (tursoUrl) {
    const endpoint = tursoUrl.replace(/^libsql:\/\//i, 'https://').replace(/\/+$/, '') + '/v2/pipeline';
    const args = params.map((v) => typeof v === 'number' ? { type: 'integer', value: String(v) } : v == null ? { type: 'null', value: null } : { type: 'text', value: String(v) });
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(tursoToken ? { Authorization: `Bearer ${tursoToken}` } : {}) },
      body: JSON.stringify({ requests: [{ type: 'execute', stmt: { sql, args } }, { type: 'close' }] }),
    });
    if (!res.ok) throw new Error(`Turso query failed: ${res.status}`);
    return;
  }
  const db = new Database(path.join(process.cwd(), 'data', 'veriseal.db'));
  db.prepare(sql).run(...params);
  db.close();
}

function getTestHmacSecret() {
  const local = loadEnvLocal();
  if (process.env.VERISEAL_HMAC_SECRET ?? local.VERISEAL_HMAC_SECRET) {
    return Buffer.from(process.env.VERISEAL_HMAC_SECRET ?? local.VERISEAL_HMAC_SECRET, 'utf8');
  }
  return Buffer.from(fs.readFileSync(path.join(process.cwd(), 'data', 'hmac-secret.key'), 'utf8').trim(), 'hex');
}

const BASE = process.env.VERISEAL_URL ?? 'http://localhost:3000';
let pass = 0, fail = 0;
const ok = (cond, label, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? '  ✓' : '  ✗'} ${label}${extra ? `  (${extra})` : ''}`); };

class Client {
  cookie = '';
  async req(url, { body, raw, method } = {}) {
    const res = await fetch(BASE + url, {
      method: method ?? (body !== undefined ? 'POST' : 'GET'),
      headers: { 'content-type': 'application/json', cookie: this.cookie },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect: 'manual',
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    if (raw) return res;
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  }
  login(username, password = 'demo1234') { return this.req('/api/auth/login', { body: { username, password } }); }
  async download(id, version) {
    const res = await this.req(`/api/documents/${id}/download${version ? `?version=${version}` : ''}`, { raw: true });
    return { status: res.status, bytes: Buffer.from(await res.arrayBuffer()) };
  }
  check(bytes, name = 'returned.docx') { return this.req('/api/check', { body: { name, b64: Buffer.from(bytes).toString('base64') } }).then((r) => r.data); }
}

/** Edit word/document.xml inside a .docx, the way saving in Word would. */
async function editDocx(bytes, fn, { dropCustomProps = false } = {}) {
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('word/document.xml').async('string');
  zip.file('word/document.xml', fn(xml));
  if (dropCustomProps) zip.remove('docProps/custom.xml');
  return zip.generateAsync({ type: 'nodebuffer' });
}
const para = (t) => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;

async function minimalDocx(lines) {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${lines.map(para).join('')}<w:sectPr/></w:body></w:document>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function main() {
  console.log(`VeriTrust self-test → ${BASE}\n`);
  const alice = new Client(), bob = new Client(), syed = new Client(), anon = new Client();

  console.log('Accounts');
  ok((await alice.login('alice', 'wrong')).status === 401, 'wrong password is refused');
  ok((await alice.login('alice')).status === 200, 'alice logs in');
  await alice.req('/api/reset', { body: {} });
  ok((await alice.login('alice')).status === 200, 'demo data reset, alice logs in again');
  await bob.login('bob'); await syed.login('syed');
  const uname = `carol${Date.now() % 100000}`;
  const carolEmail = `${uname}@example.com`;
  ok((await anon.req('/api/auth/signup', { body: { username: uname, name: 'Carol Test', email: carolEmail, password: 'carolpass1' } })).status === 400, 'direct self-signup without OTP is refused');
  const made = await alice.req('/api/auth/signup', { body: { username: uname, name: 'Carol Test', email: carolEmail, password: 'carolpass1', forSomeoneElse: true } });
  ok(made.status === 200 && made.data.loggedIn === false, 'alice creates an account for someone else (stays logged in)');
  ok((await new Client().login(uname, 'carolpass1')).status === 200, 'the new person can log in with their password');
  const me = await alice.req('/api/auth/me');
  ok(me.data?.user?.username === 'alice', 'alice is still alice after creating the account');

  console.log('\nInvoice: download → edit offline → check');
  const inv = await alice.download('VS-INV-0142');
  ok(inv.status === 200 && inv.bytes.subarray(0, 2).toString() === 'PK', 'alice downloads the Word file');
  let r = await anon.check(inv.bytes);
  ok(r.status === 'GENUINE', 'untouched file → GENUINE', r.status);
  const xml = await (await JSZip.loadAsync(inv.bytes)).file('word/document.xml').async('string');
  const amountRe = /1,?500\.00/;
  ok(amountRe.test(xml), 'amount 1500.00 is visible in the Word file');
  r = await anon.check(await editDocx(inv.bytes, (x) => x.replace(amountRe, '9,500.00')));
  ok(r.status === 'TAMPERED', 'amount changed in Word → TAMPERED', r.status);
  const ch = r.changes?.[0];
  ok(ch?.kind === 'changed' && /1,?500/.test(ch.before ?? '') && /9,500/.test(ch.after ?? ''), 'shows what changed: original vs edited', ch ? `${ch.label}: ${ch.before} → ${ch.after}` : 'no change listed');
  r = await anon.check(await editDocx(inv.bytes, (x) => x.replace('<w:body>', '<w:body>' + para('Payment is waived.'))));
  ok(r.status === 'TAMPERED' && r.changes.some((c) => c.kind === 'added'), 'added paragraph → TAMPERED (added)', r.status);
  r = await anon.check(await editDocx(inv.bytes, (x) => x, { dropCustomProps: true }));
  ok(r.status !== 'GENUINE' || r.checks?.signatureValid, 'stripping hidden properties does not fake a pass', r.status);
  r = await anon.check(await minimalDocx(['Just some random Word file']));
  ok(r.status === 'UNPROTECTED', 'random Word file → UNPROTECTED', r.status);

  console.log('\nPrivate agreement (encrypted)');
  ok((await alice.download('VS-AGR-0007')).status === 200, 'sender (alice) can download it');
  ok((await bob.download('VS-AGR-0007')).status === 200, 'recipient (bob) can download it');
  ok((await syed.download('VS-AGR-0007')).status >= 400, 'outsider (syed) cannot download it');
  const dBob = (await bob.req('/api/documents/VS-AGR-0007/decrypt', { body: {} })).data;
  ok(dBob.ok === true && /48,?000/.test(JSON.stringify(dBob.body)), 'bob opens it with his own key');
  const dSyed = (await syed.req('/api/documents/VS-AGR-0007/decrypt', { body: {} }));
  ok(dSyed.data.ok !== true, 'syed’s key does not fit');

  console.log('\nProtect your own Word file');
  const own = await minimalDocx(['Service agreement', 'The fee is 200 per hour.', 'Signed in good faith.']);
  const protectedDoc = await alice.req('/api/documents', { body: { recipientId: 'bob', docType: 'Word document', title: 'My own file', mode: 'public', attachment: { name: 'mine.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', b64: own.toString('base64') } } });
  ok(protectedDoc.status === 200 && protectedDoc.data.docId, 'uploaded Word file is protected', protectedDoc.data.docId ?? protectedDoc.data.error);
  const ownId = protectedDoc.data.docId;
  const ownFile = await bob.download(ownId);
  ok((await anon.check(ownFile.bytes)).status === 'GENUINE', 'its protected copy checks GENUINE');
  r = await anon.check(await editDocx(ownFile.bytes, (x) => x.replace('200 per hour', '20 per hour')));
  ok(r.status === 'TAMPERED' && r.changes?.[0]?.before?.includes('200 per hour'), 'edited copy → TAMPERED with original text', r.status);

  console.log('\nUpdates and old versions');
  const am = await alice.req('/api/documents/VS-INV-0142/amend', { body: { changes: { amount: '1600.00' }, note: 'Corrected amount' } });
  ok(am.status === 200 && am.data.version === 2, 'alice re-protects the invoice as version 2');
  r = await anon.check(inv.bytes);
  ok(r.status === 'OUTDATED', 'the old v1 file now reports OUTDATED', r.status);
  ok((await bob.req('/api/documents/VS-INV-0142/amend', { body: { changes: { amount: '1.00' } } })).status === 403, 'bob cannot update alice’s document');

  console.log('\nDatabase tampering and recovery');
  await runDbSql("UPDATE documents SET amount = '99999.00' WHERE id = 'VS-INV-0142'");
  let d = (await anon.req('/api/documents/VS-INV-0142')).data;
  ok(d.verification?.status === 'TAMPERED', 'direct database edit is detected', d.verification?.status);
  const fresh = await alice.download('VS-INV-0142');
  ok((await anon.check(fresh.bytes)).status === 'GENUINE', 'downloads still come from the protected backup');
  ok((await bob.req('/api/documents/VS-INV-0142/restore', { body: { version: 2 } })).status === 403, 'bob cannot restore alice’s document');
  ok((await alice.req('/api/documents/VS-INV-0142/restore', { body: { version: 2 } })).status === 200, 'alice restores version 2');
  d = (await anon.req('/api/documents/VS-INV-0142')).data;
  ok(d.verification?.status === 'VERIFIED', 'record is VERIFIED again', d.verification?.status);

  console.log('\nDelete extra files to free database space');
  ok((await bob.req(`/api/documents/${ownId}`, { method: 'DELETE' })).status === 403, 'bob cannot delete alice’s document');
  const delOne = await alice.req(`/api/documents/${ownId}`, { method: 'DELETE' });
  ok(delOne.status === 200 && delOne.data.deleted === 1, 'alice deletes her extra document');
  ok((await anon.req(`/api/documents/${ownId}`)).status === 404, 'deleted document is removed from DB');
  const extra1 = (await alice.req('/api/documents', { body: { recipientId: 'bob', docType: 'Invoice', title: 'Extra 1', mode: 'public', content: 'Extra file 1' } })).data.docId;
  const extra2 = (await alice.req('/api/documents', { body: { recipientId: 'bob', docType: 'Invoice', title: 'Extra 2', mode: 'public', content: 'Extra file 2' } })).data.docId;
  const delBulk = await alice.req('/api/documents/delete', { body: { ids: [extra1, extra2] } });
  ok(delBulk.status === 200 && delBulk.data.deleted === 2, 'alice bulk-deletes multiple extra documents');
  ok((await anon.req(`/api/documents/${extra1}`)).status === 404 && (await anon.req(`/api/documents/${extra2}`)).status === 404, 'bulk-deleted documents are removed from DB');

  console.log('\nAccount settings: change password & delete account');
  const carol = new Client();
  await carol.login(uname, 'carolpass1');
  ok((await carol.req('/api/auth/change-password', { body: { oldPassword: 'wrong', newPassword: 'carolpass2' } })).status === 401, 'wrong old password is refused');
  ok((await carol.req('/api/auth/change-password', { body: { oldPassword: 'carolpass1', newPassword: 'carolpass2' } })).status === 200, 'carol changes her password');
  ok((await new Client().login(uname, 'carolpass1')).status === 401, 'old password no longer works');
  ok((await new Client().login(uname, 'carolpass2')).status === 200, 'new password logs in');

  console.log('\nEmail OTP password reset');
  const testOtp = '654321';
  const otpHash = crypto.createHmac('sha256', getTestHmacSecret()).update(`reset:${carolEmail}:${testOtp}`).digest('hex');
  const now = new Date().toISOString();
  const exp = new Date(Date.now() + 600_000).toISOString();
  await runDbSql('INSERT INTO email_otps (id,email,purpose,otp_hash,payload_json,attempts,expires_at,created_at) VALUES (?,?,?,?,?,?,?,?)',
    [`OTP-TEST-${Date.now()}`, carolEmail, 'reset', otpHash, null, 0, exp, now]);
  ok((await anon.req('/api/auth/forgot-password', { body: { email: carolEmail, otp: '000000', newPassword: 'carolpass3' } })).status === 401, 'wrong OTP is refused');
  ok((await anon.req('/api/auth/forgot-password', { body: { email: carolEmail, otp: testOtp, newPassword: 'carolpass3' } })).status === 200, 'valid OTP resets password');
  ok((await new Client().login(uname, 'carolpass3')).status === 200, 'password after OTP reset logs in');
  await carol.login(uname, 'carolpass3');

  const carolDoc = (await carol.req('/api/documents', { body: { recipientId: 'bob', docType: 'Invoice', title: 'Carol temp', mode: 'public', content: 'Temp' } })).data.docId;
  ok((await carol.req('/api/auth/delete-account', { body: { password: 'wrong' } })).status === 401, 'wrong password refuses account deletion');
  const delAcc = await carol.req('/api/auth/delete-account', { body: { password: 'carolpass3' } });
  ok(delAcc.status === 200 && delAcc.data.deletedDocuments === 1, 'carol deletes her account and sent document');
  ok((await new Client().login(uname, 'carolpass3')).status === 401 && (await anon.req(`/api/documents/${carolDoc}`)).status === 404, 'deleted account and its document are gone');

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });

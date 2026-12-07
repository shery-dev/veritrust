/**
 * Dual-mode SQLite storage:
 *  - Remote Turso (libSQL / Hrana HTTP `/v2/pipeline`) when `TURSO_DATABASE_URL` is set.
 *  - Local SQLite file (`data/veriseal.db` via `better-sqlite3`) otherwise.
 *
 * The schema is created and demo data seeded automatically on first use.
 */
import Database from 'better-sqlite3';
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AppError } from './errors';
import { seed } from './seed';

export const DATA_DIR = path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'veriseal.db');
const SECRET_FILE = path.join(DATA_DIR, 'hmac-secret.key');
const SCHEMA_VERSION = 2;

export const SNAPSHOTS_DELETE_TRIGGER_SQL = `CREATE TRIGGER IF NOT EXISTS snapshots_append_only_delete
   BEFORE DELETE ON snapshots BEGIN SELECT RAISE(ABORT, 'snapshots are append-only'); END`;

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id             TEXT PRIMARY KEY,
    username       TEXT NOT NULL UNIQUE,
    email          TEXT,
    name           TEXT NOT NULL,
    role           TEXT NOT NULL,
    initials       TEXT NOT NULL,
    color          TEXT NOT NULL,
    password_hash  TEXT NOT NULL,
    created_by     TEXT,
    created_at     TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS email_otps (
    id            TEXT PRIMARY KEY,
    email         TEXT NOT NULL,
    purpose       TEXT NOT NULL,
    otp_hash      TEXT NOT NULL,
    payload_json  TEXT,
    attempts      INTEGER NOT NULL DEFAULT 0,
    expires_at    TEXT NOT NULL,
    created_at    TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash  TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id),
    created_at  TEXT NOT NULL,
    expires_at  TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS keys (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id),
    algorithm    TEXT NOT NULL,
    public_pem   TEXT NOT NULL,
    private_pem  TEXT NOT NULL,
    fingerprint  TEXT NOT NULL,
    active       INTEGER NOT NULL DEFAULT 1,
    created_at   TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS documents (
    id               TEXT PRIMARY KEY,
    version          INTEGER NOT NULL,
    doc_type         TEXT NOT NULL,
    title            TEXT NOT NULL,
    issuer_id        TEXT NOT NULL,
    issuer_name      TEXT NOT NULL,
    recipient_id     TEXT NOT NULL,
    recipient_name   TEXT NOT NULL,
    issued_at        TEXT NOT NULL,
    mode             TEXT NOT NULL,
    currency         TEXT,
    amount           TEXT,
    content          TEXT,
    attachment_name  TEXT,
    attachment_mime  TEXT,
    attachment_b64   TEXT,
    enc_ciphertext   TEXT,
    enc_iv           TEXT,
    enc_tag          TEXT,
    enc_wrapped_key  TEXT,
    enc_key_wrap     TEXT,
    enc_ephemeral_pub TEXT,
    enc_recipient_key_id TEXT,
    enc_recipient_fp TEXT,
    enc_sender_wrapped_key TEXT,
    enc_sender_key_wrap TEXT,
    enc_sender_ephemeral_pub TEXT,
    enc_sender_key_id TEXT,
    enc_sender_fp    TEXT,
    file_salt        TEXT,
    file_units       TEXT,
    file_digest      TEXT,
    file_sig         TEXT,
    sha256           TEXT NOT NULL,
    signature        TEXT NOT NULL,
    sig_alg          TEXT NOT NULL,
    signer_key_id    TEXT NOT NULL,
    signer_fp        TEXT NOT NULL,
    hmac             TEXT NOT NULL,
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS snapshots (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    doc_id         TEXT NOT NULL REFERENCES documents(id),
    version        INTEGER NOT NULL,
    canonical      TEXT NOT NULL,
    row_json       TEXT NOT NULL,
    sha256         TEXT NOT NULL,
    signature      TEXT NOT NULL,
    sig_alg        TEXT NOT NULL,
    signer_key_id  TEXT NOT NULL,
    signer_fp      TEXT NOT NULL,
    hmac           TEXT NOT NULL,
    note           TEXT,
    created_at     TEXT NOT NULL,
    UNIQUE (doc_id, version)
  )`,
  `CREATE TRIGGER IF NOT EXISTS snapshots_append_only_update
   BEFORE UPDATE ON snapshots BEGIN SELECT RAISE(ABORT, 'snapshots are append-only'); END`,
  SNAPSHOTS_DELETE_TRIGGER_SQL,
  `CREATE TABLE IF NOT EXISTS events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    doc_id      TEXT,
    kind        TEXT NOT NULL,
    message     TEXT NOT NULL,
    detail      TEXT,
    created_at  TEXT NOT NULL
  )`,
];

const DROP_STATEMENTS = [
  'DROP TRIGGER IF EXISTS snapshots_append_only_update',
  'DROP TRIGGER IF EXISTS snapshots_append_only_delete',
  'DROP TABLE IF EXISTS email_otps',
  'DROP TABLE IF EXISTS events',
  'DROP TABLE IF EXISTS snapshots',
  'DROP TABLE IF EXISTS documents',
  'DROP TABLE IF EXISTS keys',
  'DROP TABLE IF EXISTS sessions',
  'DROP TABLE IF EXISTS users',
];

export type SqlParams = unknown[] | Record<string, unknown>;

export interface DbStatement {
  sql: string;
  params?: SqlParams;
}

export interface DbClient {
  get<T = Record<string, unknown>>(sql: string, params?: SqlParams): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, params?: SqlParams): Promise<T[]>;
  run(sql: string, params?: SqlParams): Promise<void>;
  batch(statements: DbStatement[], transactional?: boolean): Promise<void>;
  close(): Promise<void>;
}

/* ------------------------------------------------------------------ */
/* Local SQLite adapter (better-sqlite3)                               */
/* ------------------------------------------------------------------ */

function runLocalStmt(db: Database.Database, sql: string, params?: SqlParams, mode: 'get' | 'all' | 'run' = 'run') {
  const stmt = db.prepare(sql);
  if (Array.isArray(params)) return stmt[mode](...params);
  if (params && typeof params === 'object') return stmt[mode](params);
  return stmt[mode]();
}

function createLocalClient(): DbClient {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  let db = new Database(DB_FILE);
  const version = db.pragma('user_version', { simple: true }) as number;
  const hasTables = (db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='users'").get() as { n: number }).n > 0;
  if (hasTables && version !== SCHEMA_VERSION) {
    db.close();
    removeDbFiles();
    db = new Database(DB_FILE);
  }
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  for (const sql of SCHEMA_STATEMENTS) db.exec(sql);
  db.pragma(`user_version = ${SCHEMA_VERSION}`);

  return {
    async get<T>(sql: string, params?: SqlParams) {
      return runLocalStmt(db, sql, params, 'get') as T | undefined;
    },
    async all<T>(sql: string, params?: SqlParams) {
      return runLocalStmt(db, sql, params, 'all') as T[];
    },
    async run(sql: string, params?: SqlParams) {
      runLocalStmt(db, sql, params, 'run');
    },
    async batch(statements: DbStatement[], transactional = true) {
      const execAll = () => {
        for (const s of statements) runLocalStmt(db, s.sql, s.params, 'run');
      };
      if (transactional) db.transaction(execAll)();
      else execAll();
    },
    async close() {
      db.close();
    },
  };
}

/* ------------------------------------------------------------------ */
/* Remote Turso adapter (Hrana HTTP /v2/pipeline)                      */
/* ------------------------------------------------------------------ */

type HranaValue =
  | { type: 'null'; value: null }
  | { type: 'integer'; value: string }
  | { type: 'float'; value: number }
  | { type: 'text'; value: string }
  | { type: 'blob'; base64: string };

interface HranaExecuteResult {
  cols: { name: string }[];
  rows: HranaValue[][];
}

interface HranaResponseItem {
  type: 'ok' | 'error';
  response?: { type: string; result?: HranaExecuteResult };
  error?: { message: string; code?: string };
}

function toHranaValue(v: unknown): HranaValue {
  if (v === null || v === undefined) return { type: 'null', value: null };
  if (typeof v === 'number') {
    return Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v };
  }
  if (typeof v === 'boolean') return { type: 'integer', value: v ? '1' : '0' };
  if (Buffer.isBuffer(v)) return { type: 'blob', base64: v.toString('base64') };
  return { type: 'text', value: String(v) };
}

function fromHranaValue(v: HranaValue): unknown {
  if (v.type === 'null') return null;
  if (v.type === 'integer' || v.type === 'float') return Number(v.value);
  if (v.type === 'blob') return Buffer.from(v.base64, 'base64');
  return v.value;
}

function buildHranaStmt(sql: string, params?: SqlParams) {
  if (Array.isArray(params)) {
    return { sql, args: params.map(toHranaValue) };
  }
  if (params && typeof params === 'object') {
    return {
      sql,
      named_args: Object.entries(params).map(([name, val]) => ({ name, value: toHranaValue(val) })),
    };
  }
  return { sql };
}

function tursoPipelineUrl(rawUrl: string): string {
  const httpUrl = rawUrl.trim().replace(/^libsql:\/\//i, 'https://').replace(/\/+$/, '');
  return `${httpUrl}/v2/pipeline`;
}

async function createTursoClient(rawUrl: string, authToken?: string): Promise<DbClient> {
  const endpoint = tursoPipelineUrl(rawUrl);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (authToken) headers.Authorization = `Bearer ${authToken}`;

  async function pipeline(statements: DbStatement[]): Promise<HranaExecuteResult[]> {
    const requests = [
      ...statements.map((s) => ({ type: 'execute', stmt: buildHranaStmt(s.sql, s.params) })),
      { type: 'close' },
    ];
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ requests }),
      cache: 'no-store',
    });
    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText);
      throw new Error(`Turso HTTP ${res.status}: ${text}`);
    }
    const payload = (await res.json()) as { results: HranaResponseItem[] };
    const out: HranaExecuteResult[] = [];
    for (let i = 0; i < statements.length; i++) {
      const item = payload.results[i];
      if (!item || item.type === 'error') {
        throw new Error(item?.error?.message ?? 'Turso query failed');
      }
      if (item.response?.result) out.push(item.response.result);
    }
    return out;
  }

  function mapRows<T>(result: HranaExecuteResult): T[] {
    const cols = result.cols.map((c) => c.name);
    return result.rows.map((row) => {
      const obj: Record<string, unknown> = {};
      for (let i = 0; i < cols.length; i++) obj[cols[i]] = fromHranaValue(row[i]);
      return obj as T;
    });
  }

  const client: DbClient = {
    async get<T>(sql: string, params?: SqlParams) {
      const [res] = await pipeline([{ sql, params }]);
      return mapRows<T>(res)[0];
    },
    async all<T>(sql: string, params?: SqlParams) {
      const [res] = await pipeline([{ sql, params }]);
      return mapRows<T>(res);
    },
    async run(sql: string, params?: SqlParams) {
      await pipeline([{ sql, params }]);
    },
    async batch(statements: DbStatement[], transactional = true) {
      if (statements.length === 0) return;
      const list = transactional
        ? [{ sql: 'BEGIN' }, ...statements, { sql: 'COMMIT' }]
        : statements;
      await pipeline(list);
    },
    async close() {
      // Stateless HTTP client; nothing to close.
    },
  };

  await client.batch(SCHEMA_STATEMENTS.map((sql) => ({ sql })), false);
  return client;
}

/* ------------------------------------------------------------------ */
/* Lifecycle & HMAC secret                                             */
/* ------------------------------------------------------------------ */

type G = typeof globalThis & {
  __veriseal_db?: DbClient;
  __veriseal_init?: Promise<DbClient>;
  __veriseal_secret?: Buffer;
};
const g = globalThis as G;
const bootClient = new AsyncLocalStorage<DbClient>();

function removeDbFiles() {
  for (const f of [DB_FILE, DB_FILE + '-wal', DB_FILE + '-shm']) fs.rmSync(f, { force: true });
}

export function isTursoConfigured(): boolean {
  return !!process.env.TURSO_DATABASE_URL?.trim();
}

async function ensureMigrations(client: DbClient) {
  const cols = await client.all<{ name: string }>('PRAGMA table_info(users)');
  if (!cols.some((c) => c.name === 'email')) {
    await client.run('ALTER TABLE users ADD COLUMN email TEXT');
  }
  await client.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email) WHERE email IS NOT NULL');
}

export async function getDb(): Promise<DbClient> {
  const seedingClient = bootClient.getStore();
  if (seedingClient) return seedingClient;
  if (g.__veriseal_db) return g.__veriseal_db;
  if (!g.__veriseal_init) {
    g.__veriseal_init = (async () => {
      const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
      const client = tursoUrl
        ? await createTursoClient(tursoUrl, process.env.TURSO_AUTH_TOKEN?.trim())
        : createLocalClient();
      await ensureMigrations(client);
      const row = await client.get<{ count: number }>('SELECT COUNT(*) AS count FROM users');
      if (!row || row.count === 0) {
        await bootClient.run(client, () => seed());
      }
      g.__veriseal_db = client;
      return client;
    })().catch((err) => {
      g.__veriseal_db = undefined;
      g.__veriseal_init = undefined;
      throw err;
    });
  }
  return g.__veriseal_init;
}

/** Server-side HMAC secret (from `VERISEAL_HMAC_SECRET` env var, or `data/hmac-secret.key` locally). */
export function getHmacSecret(): Buffer {
  if (g.__veriseal_secret) return g.__veriseal_secret;
  if (process.env.VERISEAL_HMAC_SECRET) {
    g.__veriseal_secret = Buffer.from(process.env.VERISEAL_HMAC_SECRET, 'utf8');
    return g.__veriseal_secret;
  }
  if (isTursoConfigured()) {
    throw new AppError('VERISEAL_HMAC_SECRET environment variable must be set when using Turso.', 500);
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(SECRET_FILE)) fs.writeFileSync(SECRET_FILE, crypto.randomBytes(32).toString('hex'));
  g.__veriseal_secret = Buffer.from(fs.readFileSync(SECRET_FILE, 'utf8').trim(), 'hex');
  return g.__veriseal_secret;
}

/** Wipe the database and re-seed from scratch ("Reset demo data"). */
export async function resetDatabase() {
  if (isTursoConfigured()) {
    const db = await getDb();
    await db.batch(DROP_STATEMENTS.map((sql) => ({ sql })), false);
    await db.batch(SCHEMA_STATEMENTS.map((sql) => ({ sql })), false);
    await ensureMigrations(db);
    await seed();
    return;
  }
  if (g.__veriseal_db) {
    await g.__veriseal_db.close();
    g.__veriseal_db = undefined;
  }
  g.__veriseal_init = undefined;
  removeDbFiles();
  await getDb();
}

export const nowIso = () => new Date().toISOString();

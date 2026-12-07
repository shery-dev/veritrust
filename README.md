<div align="center">

# VeriTrust

**Tamper-Evident Document Protection, Hybrid Encryption, Verification & Recovery Portal**

[![Next.js](https://img.shields.io/badge/Next.js-15-black?logo=next.js)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-149eca?logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06b6d4?logo=tailwindcss)](https://tailwindcss.com/)
[![SQLite / Turso](https://img.shields.io/badge/Database-SQLite_%2F_Turso-4ff8d2)](https://turso.tech/)

</div>

VeriTrust is a web portal for issuing high-trust documents—such as invoices, academic certificates, agreements, and custom Word files—so that **any unauthorised change is detected immediately** and **authentic versions can be cryptographically restored**.

Every issued document can be downloaded as a **protected Word (`.docx`) file**, edited or shared offline, and uploaded back to **Check a file** to determine whether it is **Genuine**, **Tampered** (highlighting every changed, added, or removed paragraph alongside the original text), **Outdated**, or **Unprotected**.

---

## Security Highlights

| Security Pillar | Mechanism in VeriTrust |
|---|---|
| **Integrity** | `SHA-256` over deterministic canonical JSON (`canonicalize`), `HMAC-SHA256` server audit tag, and per-paragraph `HMAC-SHA256(secret, salt \|\| text)` Word protection fingerprints |
| **Authenticity & Non-Repudiation** | Digital signatures using **ECDSA (NIST P-256 + SHA-256)** or **RSA-PSS (RSA-2048, MGF1-SHA256, 32-byte salt)** |
| **Trust via Key Pinning** | Public keys and their `SHA-256` SPKI fingerprints are registered and pinned in the Key Vault (no X.509 CAs or CRLs) |
| **Confidentiality (Optional)** | Hybrid encryption: **AES-256-GCM** (96-bit IV, 128-bit tag, public metadata bound as AAD) + dual key wrapping for recipient & sender via **RSA-OAEP-SHA256** or **ECIES** (ephemeral ECDH P-256 → HKDF-SHA256 → AES-256-GCM) |
| **Availability & Recovery** | Append-only `snapshots` table enforced by SQLite `BEFORE UPDATE` / `BEFORE DELETE` triggers; snapshots are re-verified cryptographically before any restore |
| **Authentication** | Salted **scrypt** password hashes (`N=16384, r=8, p=1`), `httpOnly` random 256-bit session cookies stored as `SHA-256` digests, and constant-time comparisons (`timingSafeEqual`) |

---

## 1. Quick Start (Local)

**Prerequisite:** Node.js 20 LTS or newer (tested on Node 24). Works out of the box with local SQLite (`data/veriseal.db`) — no external database server required.

```bash
npm install
npm run dev
```

Or run the production build locally:

```bash
npm run build
npm run start
```

Open **[http://localhost:3000](http://localhost:3000)**.

### Demo Accounts

On first start, VeriTrust automatically creates the schema and seeds three demo accounts (password **`demo1234`** for all three):

| Identity | Username | Role | Keypair |
|---|---|---|---|
| **Alice Carter** | `alice` | Finance Officer · Signer | ECC P-256 (`ECDSA`) |
| **Bob Mitchell** | `bob` | Auditor · Recipient | RSA-2048 (`RSA-PSS` / `RSA-OAEP`) |
| **Syed Hassan** | `syed` | Registrar / Admin | RSA-2048 (`RSA-PSS` / `RSA-OAEP`) |

Seeded documents:
- `VS-INV-0142` — Invoice ($1,500.00, Alice → Bob, public ECDSA P-256)
- `VS-AGR-0007` — NDA & Data Processing Agreement ($48,000.00, Alice → Bob, confidential AES-256-GCM + RSA-OAEP + ECIES)
- `VS-CRT-2026` — Course Completion Certificate (Syed → Alice, RSA-PSS, includes **v1** and **v2**)

### Useful Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Start Next.js dev server on port 3000 |
| `npm run build && npm run start` | Build and run optimized production server on port 3000 |
| `npm run selftest` | Run 30 end-to-end HTTP + `.docx` + DB tampering tests *(resets demo data)* |
| `npm run reset-db` | Delete local `data/` so fresh demo data is seeded on next start |

---

## 2. Deploying to Vercel + Turso

VeriTrust includes a dual-mode database adapter in [`lib/db.ts`](lib/db.ts):
- **Local mode (default):** uses `better-sqlite3` (`data/veriseal.db` + `data/hmac-secret.key`) when `TURSO_DATABASE_URL` is not set.
- **Turso / Vercel mode:** connects to **Turso (`libsql://...`)** over its `/v2/pipeline` HTTPS API with zero extra runtime dependencies when `TURSO_DATABASE_URL` is configured.

### Setup Steps
1. Create a database on [Turso](https://turso.tech/) and generate a **Read & Write** auth token.
2. Generate a random 64-character hex HMAC secret:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
3. For local testing against Turso, copy `.env.example` to `.env.local` and fill in your values.
4. For **Vercel**, add these Environment Variables in **Project Settings → Environment Variables**:
   - `TURSO_DATABASE_URL` — e.g. `libsql://your-db.turso.io`
   - `TURSO_AUTH_TOKEN` — your Turso token
   - `VERISEAL_HMAC_SECRET` — your 64-character hex secret
   - `BREVO_API_KEY` — your Brevo v3 API key *(for email OTP on self-signup & forgot password)*
   - `BREVO_SENDER_EMAIL` — your verified sender email in Brevo
   - `BREVO_SENDER_NAME` — optional display name (defaults to `VeriTrust`)

---

## 3. How It Works

### 3.1 Issuing & Protecting a Document
```text
form / .docx paragraphs ─► normalize & HMAC fingerprint ─► sign protection list
         │
         ▼
   [Confidential? AES-256-GCM + wrap key for recipient & sender]
         │
         ▼
   canonical JSON ─► SHA-256 ─► ECDSA / RSA-PSS sign ─► HMAC-SHA256 ─► save row + v1 snapshot
```

1. **Word-file protection:** Each paragraph is normalized (`normalizeText`) and fingerprinted as `HMAC-SHA256(server_secret, salt || text)`. The ordered list of `(label, fingerprint)` pairs is canonicalized and signed by the issuer (`file_sig`).
2. **Confidentiality (optional):** Body fields and attachments are encrypted with `AES-256-GCM` (with public metadata bound as AAD). The 32-byte AES key is wrapped twice—for the recipient and for the sender—using `RSA-OAEP-SHA256` or `ECIES`.
3. **Canonicalize, hash, sign & MAC:** Metadata, protection ID, and body (or encrypted envelope) are serialized with recursively sorted keys and no whitespace, then hashed (`SHA-256`), signed (`ECDSA` / `RSA-PSS`), and stamped (`HMAC-SHA256` using the external server secret).
4. **Immutable snapshot & `.docx` export:** Every version is appended to `snapshots`. Downloaded `.docx` files are always generated from the verified snapshot, embedding a locked visible `"VeriTrust digital protection"` block and custom XML properties (`VeriTrust.DocId`, `VeriTrust.Version`, `VeriTrust.ProtectionId`).

### 3.2 Verifying & Tamper Detection
- **Uploaded `.docx` (`/check`):** Extracts the document ID & version, loads the immutable snapshot, re-fingerprints every paragraph with the stored salt and server secret, checks the issuer's signature (`file_sig`), and runs a **Longest Common Subsequence (LCS)** diff to pinpoint exact **changed**, **added**, or **removed** paragraphs (`GENUINE`, `OUTDATED`, `TAMPERED`, or `UNPROTECTED`).
- **Stored record (`/verify/[id]`):** Rebuilds canonical JSON from the live `documents` row and verifies `SHA-256`, pinned digital signature, `HMAC-SHA256`, and Word protection. If any check fails, the live row is diffed column-by-column against the latest intact snapshot so the issuer can inspect the exact tampered fields and click **Restore** (which re-verifies the snapshot before writing it back).

---

## 4. Project Structure

```text
├── app/
│   ├── page.tsx                  # Dashboard & Key Vault
│   ├── create/page.tsx           # Create, protect & encrypt (+ live pipeline preview)
│   ├── check/page.tsx            # Upload a .docx file → genuine / tampered / outdated / unprotected
│   ├── people/page.tsx           # Accounts, keypairs, reset demo data
│   ├── login, signup             # Password auth (scrypt + httpOnly session cookies)
│   ├── verify/[id]/page.tsx      # Verification banner, Crypto Inspector, recovery & audit log
│   ├── about-crypto/page.tsx     # Cryptography & architecture explainer
│   └── api/                      # Next.js App Router API endpoints
├── lib/
│   ├── crypto.ts                 # Node crypto primitives (ECDSA, RSA-PSS, AES-GCM, RSA-OAEP, ECIES, HKDF)
│   ├── db.ts                     # Dual-mode SQLite / Turso HTTP adapter, schema triggers, HMAC secret
│   ├── documents.ts              # Issue, verify, decrypt, amend, restore & audit logic
│   ├── docx.ts                   # .docx ZIP/XML builder, paragraph extractor & locked protection block
│   ├── fileverify.ts             # Uploaded .docx verification & LCS paragraph diff
│   ├── auth.ts                   # scrypt password hashing & SHA-256 session cookies
│   └── seed.ts                   # Demo users, keypairs & protected documents
├── components/                   # Shared UI components
└── scripts/selftest.mjs          # 30-check end-to-end verification suite
```

---

## 5. Algorithm Summary

| Purpose | Algorithm | Parameters |
|---|---|---|
| Keypairs | ECC NIST P-256 (`secp256r1`) · RSA-2048 | `e = 65537`, PEM (SPKI / PKCS#8) |
| Key fingerprint | `SHA-256` of DER `SubjectPublicKeyInfo` | Colon-separated hex |
| Digest | `SHA-256` | Over canonical JSON (UTF-8) |
| Audit MAC | `HMAC-SHA256` | 256-bit server secret |
| Signatures | `ECDSA P-256 + SHA-256` (DER) · `RSA-PSS + SHA-256` | PSS: `MGF1-SHA256`, salt 32 bytes |
| Payload encryption | `AES-256-GCM` | 96-bit random IV, 128-bit tag, metadata as AAD |
| Key wrapping | `RSA-OAEP (SHA-256)` · `ECIES` (`ECDH P-256 → HKDF-SHA256 → AES-256-GCM`) | Fresh ephemeral key per document |
| Passwords | `scrypt` | `N = 16384`, `r = 8`, `p = 1`, 16-byte random salt |
| Recovery | Append-only signed snapshots | Trigger-enforced, re-verified before restore |

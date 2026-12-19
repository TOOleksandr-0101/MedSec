# MedSec Backend

REST API, database, authentication, consent management, and credential verification for MedSec.

> ⚠️ Hackathon prototype (Zcash Build Weekend Kazakhstan 2026). **Synthetic data only.** Not production-ready; no claim of regulatory compliance.

- API contract: [`../docs/api.md`](../docs/api.md) (normative)
- Stack: Node.js ≥ 22.13 · TypeScript · Express 5 · SQLite (`node:sqlite`) · Zod · Node.js `crypto` · Vitest

---

## 1. Quick start

```bash
cd backend
npm install
cp .env.example .env
# fill in the secrets:
#   DATA_ENCRYPTION_KEY=$(openssl rand -base64 32)
#   BLOCKCHAIN_SERVICE_TOKEN=$(openssl rand -hex 32)
#   SEED_DEMO_PASSWORD=<choose a local demo password, min 12 chars>
npm run db:init        # recreate the SQLite DB, seed demo accounts, create issuer keys
npm run dev            # http://localhost:3001/api
npm test               # automated tests
```

Optional, for development without the Zcash module:

```bash
npm run blockchain:sim   # ⚠️ SIMULATOR on :4000 — NOT ZCASH, reports mode "simulation"
npm run demo             # runs the 7 demo steps against the running backend
```

| Script | Purpose |
|---|---|
| `npm run dev` | Start the API with auto-reload |
| `npm start` | Start the API |
| `npm run db:init` | **Delete** the local DB, recreate schema, seed synthetic accounts, ensure issuer keys |
| `npm run keys:generate` | Only ensure clinic Ed25519 key files exist and are registered |
| `npm run blockchain:sim` | In-memory blockchain service **simulator** (docs/api.md §5), always `mode: "simulation"` |
| `npm run demo` | Seven-step demo through the HTTP API (needs a running backend) |
| `npm run typecheck` | TypeScript type check |
| `npm test` | Vitest test suite |
| `npm run test:zcash` | Real Zcash testnet e2e acceptance test (needs the `feature/zcash` service) |

### Demo accounts (synthetic)

| Email | Role | Organization |
|---|---|---|
| `clinic@medsec.demo` | clinic | Synthetic City Clinic No. 1 |
| `student@medsec.demo` | student | — |
| `student2@medsec.demo` | student | — |
| `university@medsec.demo` | university | Demo Technical University |
| `university2@medsec.demo` | university | Other Demo University |

Password: the value of `SEED_DEMO_PASSWORD` in your local `.env`.

### Frontend integration

Use a Vite dev proxy so the session cookie is same-origin:

```ts
// vite.config.ts
server: { proxy: { "/api": "http://localhost:3001" } }
```

Send requests with `credentials: "include"`. State-changing requests need `Content-Type: application/json` (the browser adds `Origin` automatically). With curl, add `-H "Origin: http://localhost:5173"`.

### Blockchain integration

Set `BLOCKCHAIN_SERVICE_URL` (default `http://localhost:4000`) and the shared `BLOCKCHAIN_SERVICE_TOKEN`. The service must implement docs/api.md §5. The backend sends **only** the 64-hex commitment.

---

## 2. Architecture

```
src/
├── server.ts              entry point (binds 127.0.0.1:PORT)
├── app.ts                 Express app factory — dependencies injected (db, config, blockchain, clock)
├── config.ts              env loading + Zod validation (fails fast, never prints secrets)
├── schemas.ts             Zod request schemas, claim definitions, disclosure policy
├── errors.ts              AppError → { error } envelope
├── crypto/
│   ├── canonical.ts       MedSec-CJSON v1 (deterministic JSON, §3.1)
│   ├── hashing.ts         SHA-256, salted claim digests, commitments, CSPRNG salts
│   ├── signing.ts         Ed25519 sign/verify, keyId
│   ├── encryption.ts      AES-256-GCM (random IV, AAD = credential ID)
│   └── passwords.ts       scrypt hashing
├── middleware/
│   ├── security.ts        Origin allow-list, JSON-only, no-store, rate limiter
│   ├── auth.ts            session → req.user, role checks
│   └── errors.ts          safe error responses
├── routes/                thin HTTP layer: parse → service → respond
│   ├── auth.ts  credentials.ts  grants.ts (+ verifications)  misc.ts (health, orgs, keys, audit)
├── services/              business logic + object-level access control
│   ├── credentials.ts     issuance, retrieval, private data, revocation
│   ├── anchoring.ts       anchor requests + shared on-chain evaluation rules
│   ├── blockchain-client.ts  HTTP client for the blockchain service (schema-validated)
│   ├── grants.ts          consent: create / list / revoke, presentations
│   ├── verification.ts    7-check verification pipeline
│   ├── issuer-keys.ts     trusted issuer key registry
│   ├── sessions.ts  users.ts  audit.ts
└── db/
    ├── schema.ts  database.ts  seed.ts  seed-data.ts
scripts/
├── blockchain-simulator.ts   ⚠️ simulator, not Zcash
└── demo.ts                   seven-step demo client
```

Design choices: one Express process, one SQLite file, no external services besides the blockchain service. Routes never touch SQL directly; every service function receives the authenticated user and enforces ownership itself.

### Request pipeline

`requestId → helmet → CORS (allow-list) → no-store → Origin check (unsafe methods) → JSON-only → body parser (100 kB) → cookie parser → route: requireAuth → requireRole → Zod validation → service (object-level checks) → { data } | { error }`

---

## 3. Database schema

| Table | Purpose | Sensitive content |
|---|---|---|
| `organizations` | clinics and universities | — |
| `users` | demo accounts; `CHECK` students have no organization, staff always do | scrypt hash |
| `sessions` | server-side sessions | **only SHA-256(token)** |
| `issuer_keys` | trusted Ed25519 public keys per clinic (`active`/`revoked`) | public keys only |
| `credentials` | public claims, per-claim salts, signed payload, signature, commitment | minimal-disclosure claims (plaintext, see limitations) |
| `private_medical_data` | diagnoses, notes, physician | **AES-256-GCM ciphertext** + IV + tag |
| `access_grants` | student consent: credential × university × claims × expiry | — |
| `blockchain_records` | one anchor per credential: txid, mode, status, confirmations | commitment only |
| `verifications` | university verification results and checks | **no claim values** |
| `audit_logs` | enum-only event log, scoped by student / issuer / actor org | **no free text** |

```
organizations 1─* users
organizations 1─* issuer_keys
users(student) 1─* credentials *─1 organizations(clinic)
credentials 1─1 private_medical_data
credentials 1─0..1 blockchain_records
credentials 1─* access_grants *─1 organizations(university)
access_grants 1─* verifications
```

---

## 4. Security design

| Requirement | Implementation |
|---|---|
| Password hashing | scrypt (N=2¹⁵, r=8, p=1), 16-byte salt, constant-time compare; dummy hash for unknown emails (no timing oracle) |
| Sessions | 256-bit random token in `HttpOnly; SameSite=Strict; Path=/api` cookie (`Secure` in production); DB stores SHA-256 only; 8 h absolute + 60 min idle; new token per login |
| CSRF | SameSite=Strict + exact `Origin` allow-list on every POST (incl. login) + JSON-only bodies + CORS without `*` |
| RBAC | `requireRole` per route; denials audit-logged |
| Object-level access | services check ownership/membership; foreign objects → `404` (no existence oracle) |
| Consent | grant status read from DB on every request; revocation is immediate, including during an in-flight verification (consent/revocation evaluated after the only async step) |
| Race conditions | duplicate-grant check inside `BEGIN IMMEDIATE`; per-credential in-flight lock for anchoring (no double broadcast); anchor updates bound to `txid` |
| Signatures | Ed25519 over canonical JSON; verification uses **only** the server's key registry |
| Selective disclosure | per-claim 16-byte salt, `SHA-256(canonical([salt, name, value]))` — not ZK |
| Commitment | `SHA-256(canonical(payload))`; payload contains 32-byte random nonce |
| Encryption | AES-256-GCM, random 96-bit IV per record, AAD = credential ID (no ciphertext swapping) |
| Private-data integrity | salted digest of private data inside the signed payload; checked after decryption |
| Blockchain honesty | unavailable/unconfirmed → `UNAVAILABLE`; simulation → `SIMULATED`; neither can produce `VALID`. Separate anchor-submit timeout (60 s); ambiguous timeouts are reported as such and never retried automatically |
| Input validation | Zod `.strict()` everywhere (no mass assignment), 100 kB body limit, ICD-10 / date formats |
| Safe errors | uniform envelope, no stack traces/SQL; server logs only error class + request ID |
| Data minimization | universities receive only granted claims; verification history stores no values; blockchain gets only a hash |
| Secrets | `.env`, `keys/`, `data/` are git-ignored; key files `0600`; config validated at startup |
| Caching | `Cache-Control: no-store` on all API responses |

### Security assumptions

- The backend operator is trusted: it holds the AES key and issuer private keys, runs the key registry, and stores consent/revocation state.
- The blockchain service is trusted to report its `mode` and the memo contents truthfully. Responses are schema-validated, but the backend cannot cryptographically prove the service talks to Zcash.
- TLS is terminated in front of the backend in any real deployment; in local dev the API listens on `127.0.0.1` only.
- Demo users are synthetic; the seed password is chosen locally.

---

## 5. Known limitations

- **Not zero-knowledge.** Selective disclosure is salted-hash based: disclosed values are revealed in full; undisclosed claims remain hidden only as salted digests.
- **No remote erasure.** Information a university has already received cannot be recalled. An old presentation still passes an *offline* signature check; only online verification via MedSec reflects revocation.
- **Revocation is off-chain.** Credential revocation lives in the backend DB; the Zcash anchor only proves existence/integrity at anchoring time.
- **Public claims are stored in plaintext** in `credentials.claims_json` (only private clinical data is encrypted).
- **Single AES key, no key rotation** for either the AES key or issuer keys (a revoked issuer key invalidates all its credentials).
- **Keys on disk**, not in an HSM/KMS. Anyone with filesystem access to the server can sign and decrypt.
- **In-memory rate limiter and anchoring lock** (reset on restart, correct for a single process only).
- **Stable pseudonymous subject ID** in the signed payload lets cooperating universities link presentations of the same student.
- **Trust registry is local**: the backend decides which clinics are trusted; there is no external accreditation list.
- **Lightweight sessions**: no MFA, no password reset, no account management — demo accounts only.
- The **blockchain simulator** is for development only and is clearly labeled; it is not a Zcash integration.

---

## 6. Tests

`npm test` runs 110 tests in 9 files (109 pass; the real-Zcash e2e test is skipped unless `ZCASH_E2E=1`, see [`QA.md`](QA.md)) (in-memory SQLite, temporary key directory, injectable clock):

| File | Covers |
|---|---|
| `crypto.test.ts` | canonical JSON test vector & rejects, salted digests, Ed25519, AES-GCM tamper/AAD/wrong key, scrypt |
| `auth.test.ts` | login, hashed session storage, uniform errors, rate limit, idle/absolute expiry, Origin/CSRF, CORS, safe errors, headers |
| `credentials.test.ts` | issuance, signature & commitment, encryption at rest, NFC, validation, object-level access, university denial, private-data tamper detection, revocation, expiry |
| `anchoring.test.ts` | commitment-only payload to blockchain, confirm, incorrect commitment, service down, retry rules, simulation labeling |
| `verification.test.ts` | valid, tampered (value / payload / forged key / revoked key / missing / extra / wrong type), expired, revoked, unauthorized university, revoked access, expired access, incorrect commitment, missing connection, unconfirmed, never anchored, simulation, mode switch, injected txid, private-data exposure, audit history |
| `blockchain-client.test.ts` | real HTTP client vs simulator; not configured, refused, timeout, 503, contract violation; full stack with simulator → `INDETERMINATE` |
| `demo-flow.test.ts` | the seven demo steps end to end |
| `e2e/zcash-real.test.ts` | **PENDING** real Zcash testnet acceptance test (`npm run test:zcash`) |
| `review-regressions.test.ts` | findings of the adversarial review: revocation during in-flight verification, concurrent anchoring, stale anchor refresh, body-parser 4xx, clinic audit scope, signature encoding, txid binding |

---

## 7. Attribution

Significant parts of this backend were written with the assistance of an AI coding assistant (Claude, Anthropic) under the direction of the team, and reviewed and tested by the team. Third-party dependencies: express, helmet, cors, cookie-parser, zod (runtime, MIT); tsx, vitest, supertest, @types/* (dev, MIT); typescript (dev, Apache-2.0).

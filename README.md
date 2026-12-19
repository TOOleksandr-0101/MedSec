# 1. MedSec

**Privacy-preserving medical credential exchange, anchored on Zcash.**

Zcash Build Weekend Kazakhstan 2026 · Category III: Records & Verification

> ⚠️ Hackathon prototype. All patient data is **synthetic**. MedSec is not production-ready. It makes no claim of compliance with HIPAA, GDPR, Kazakhstan medical or personal-data regulations, or any other legal framework.
>
> **Current state:** the frontend and backend work together end to end **against a blockchain simulator**. Genuine Zcash integration is **PENDING**: no testnet transaction has been made yet, so MedSec cannot currently produce a `VALID` verification. See [§23 Component status](#23-component-implementation-status).

## 2. Project overview

MedSec lets a clinic issue a digitally signed medical fitness credential. The student then controls which university sees which claims, and for how long. The university verifies the credential without ever receiving private clinical information. A salted commitment to each credential is registered on Zcash.

## 3. Problem statement

University admission requires a medical certificate (similar to form 086/u in Kazakhstan). Today the student hands over the whole document, including diagnoses, physician notes and date of birth. The admissions office only needs to know **whose** certificate it is and whether the student is **fit for study**. Paper and PDF certificates are also easy to alter and hard to check.

## 4. Target users

| User | Need |
|---|---|
| **Clinic** | Issue certificates that cannot be silently altered after issuance |
| **Student** | Share only what is necessary, with a chosen university, for a limited time, revocably |
| **University** | Check authenticity, integrity, validity and consent without handling sensitive health data |

## 5. Proposed solution

1. The clinic issues a credential:
   - each public claim is replaced in the signed payload by a salted SHA-256 digest;
   - private clinical data is encrypted with AES-256-GCM;
   - the payload is signed with Ed25519.
2. A commitment, `SHA-256(canonical payload)`, is registered on Zcash. Nothing else goes on-chain.
3. The student grants a university access to selected claims for 1–90 days. `holderName` and `fitForStudy` are mandatory.
4. The university fetches a presentation that contains only the granted claims and their salts, and submits it for verification. Seven checks produce `VALID`, `INVALID` or `INDETERMINATE`.
5. The student can revoke access at any time. Every access is recorded in the student's access history.

What makes MedSec different from ordinary document verification:
- the student controls disclosure field by field;
- the verifier never receives the full medical record;
- consent is time-limited and revocable;
- the integrity evidence is anchored outside the operator's database.

## 6. Team members and responsibilities

| Responsibility | Branch | Scope |
|---|---|---|
| Frontend | `feature/ui` | `frontend/`: clinic, student and university workspaces |
| Backend, database, security, API contract, integration / QA | `feature/api` | `backend/`, `docs/api.md` |
| Zcash integration | `feature/zcash` | `blockchain/`: anchoring service per `docs/api.md` §5 |

Three Software Engineering students. Each developer works only in their own branch and directory. Changes reach `main` through reviewed pull requests; interface changes go through `docs/api.md` first.

**PENDING:** team member names, to be added by the team.

## 7. Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["frontend/ — React + Vite (:5173)"]
  end
  subgraph Backend["backend/ — Express (:3001)"]
    API["REST API<br/>auth · RBAC · consent · verification"]
    CRY["crypto<br/>Ed25519 · SHA-256 · AES-256-GCM"]
    DB[("SQLite<br/>credentials · grants · audit")]
    API --- CRY
    API --- DB
  end
  subgraph Chain["blockchain service (:4000)"]
    SVC["Zcash anchoring service<br/>blockchain/ — PENDING"]
    SIM["development simulator<br/>mode: simulation"]
    ZEC[("Zcash testnet<br/>memo MEDSEC1:&lt;commitment&gt;")]
    SVC --> ZEC
  end
  UI -- "JSON + HttpOnly session cookie<br/>(Vite proxy /api)" --> API
  API -- "commitment only + X-Service-Token<br/>(one of the two services)" --> SVC
  API -.-> SIM
```

- **Frontend:** a single-page app. It talks only to the backend, through the Vite proxy (`/api`), so the session cookie stays same-origin. It holds no secrets and stores nothing in `localStorage`. Details: [`frontend/README.md`](frontend/README.md).
- **Backend:** one Express process with one SQLite file. All authorization decisions are made here. Details: [`backend/README.md`](backend/README.md).
- **Blockchain service:** a separate local HTTP service (`GET /health`, `POST /anchors`, `GET /anchors/:txid`). It reports its `mode` (`zcash-testnet` or `simulation`) and the commitment it reads back from the memo.
- **Contract:** [`docs/api.md`](docs/api.md) v0.4.1 is normative for all three parts.

## 8. Technology stack

| Layer | Technology |
|---|---|
| Frontend | React 19, React Router 7, Vite 7, TypeScript 5.9, Tailwind CSS 4, lucide-react |
| Backend | Node.js ≥ 22.13, TypeScript, Express 5, Zod 4, SQLite via built-in `node:sqlite` |
| Cryptography | Node.js `crypto`: Ed25519, SHA-256, AES-256-GCM, scrypt, CSPRNG |
| Tests | Backend: Vitest, Supertest. Frontend: Vitest, Testing Library, jsdom, Playwright (Google Chrome) |
| Blockchain | Zcash testnet via the `blockchain/` service (**PENDING**); a development simulator in `backend/scripts/` |

## 9. Repository structure

```
MedSec/
├── README.md                 this file
├── docs/api.md               shared API contract v0.4.1 (frontend ↔ backend ↔ blockchain service)
├── backend/                  Express API (feature/api)
│   ├── src/                  routes, services, crypto, db, middleware
│   ├── scripts/              blockchain simulator, scripted demo
│   ├── test/                 Vitest suites (+ e2e/zcash-real.test.ts, opt-in)
│   ├── .env.example          configuration template (copy to .env, never commit .env)
│   └── README, DEMO, DEFENSE (RU), QA, TEAM_HANDOFF, INTEGRATION_READINESS
├── frontend/                 React UI (feature/ui)
│   ├── src/                  pages, components, API client, session handling
│   └── test/                 Vitest (unit, DOM integration) and test/e2e (Playwright)
└── blockchain/               Zcash anchoring service (feature/zcash) — PENDING
```

## 10. Zcash integration

- **What is anchored:** the 32-byte commitment `SHA-256(canonical signed payload)`, written as the memo `MEDSEC1:<64 hex>`. The payload contains per-claim salted digests and a 32-byte random nonce, so the commitment reveals nothing and cannot be guessed.
- **Never on-chain:** names, IDs, claim values, diagnoses, organization identifiers.
- **Verification requires all of:**
  - a real Zcash mode;
  - at least 1 confirmation;
  - the commitment read back from the memo by the service equals the hash of the presented payload and the stored commitment;
  - the same txid;
  - an unchanged mode.

  A txid alone, or a transaction shown in an explorer, is **not** treated as evidence: an explorer cannot show the content of a shielded memo.
- **Failure handling:**
  - an unreachable service or a pending confirmation gives `UNAVAILABLE`; the simulator gives `SIMULATED`. Either way the result is `INDETERMINATE`, never `VALID`;
  - anchor submission has its own 60 s timeout. After an ambiguous timeout, neither the backend nor the UI resubmits automatically. The UI asks the wallet owner to check first;
  - an idempotent `POST /anchors` per commitment is requested from the Zcash service (**PENDING** agreement).
- **Why Zcash:** shielded transactions with encrypted memos let the commitment be anchored without publicly linking it to the clinic's activity, while still giving a tamper-evident, independently timestamped record. **PENDING:** the transaction type and wallet tooling are chosen and verified by `feature/zcash`.

## 11. Privacy and security model

### What each mechanism guarantees

| Mechanism | Guarantees | Does **not** guarantee |
|---|---|---|
| **Digital signatures** (Ed25519, trusted issuer key registry) | Ed25519 signatures verify that a credential was signed by the holder of a trusted issuer key and that its signed payload has not been modified | Medical accuracy. A signature does not prove that the medical information is correct |
| **Zcash commitment** (once confirmed) | A confirmed commitment provides evidence that the corresponding committed data existed by the time of blockchain inclusion; a later altered version would not match | Medical accuracy, legal validity or current authorization. It does not prevent an issuer from creating a new credential, which gets a new commitment and time |
| **Backend authorization** | The backend enforces role permissions, current access grants, credential status and revocation | Anything if the backend is compromised or unavailable: these guarantees depend on the integrity and availability of the backend |
| **Selective disclosure** (salted claim hashes) | Salted claim hashes allow selected claims to be disclosed and verified without revealing every undisclosed claim value | Hiding of disclosed values. This is **not** zero-knowledge and **not** a standards-compliant SD-JWT implementation |
| **Revocation** | Revocation prevents future authorized retrieval and online verification according to backend policy | It cannot remotely erase information that was already disclosed. An old presentation still passes an offline signature check |
| **AES-256-GCM** | Private clinical data is unreadable at rest, and tampering is detected | Protection against a compromised server, which holds the key |

### Who sees what

| Data | Who can see it |
|---|---|
| Diagnoses, clinical notes, physician (private data) | Issuing clinic and the student only. Encrypted at rest. **Never** sent to universities or to the blockchain service |
| Public claims (`holderName`, `dateOfBirth`, `fitForStudy`, `vaccinationsUpToDate`, `physicalActivityGroup`) | Clinic and student. A university sees **only granted claims** |
| Commitment | Blockchain service, Zcash |
| Access history | Student: all events about their data. University: its own actions. Clinic: its own staff's actions only, so it does not learn where the student applied |
| Verification history | University; check results only, no claim values |

### Security controls

- **Authentication:** scrypt password hashing; server-side sessions (`HttpOnly`, `SameSite=Strict`; only the token hash is stored; 8 h absolute / 60 min idle).
- **Request protection:** CSRF protection via an exact `Origin` allow-list plus JSON-only bodies.
- **Authorization:** role-based and object-level (foreign objects return `404`).
- **Input and output:** strict input validation; safe error responses; `Cache-Control: no-store`; an enum-only audit log.
- **Frontend:**
  - no `localStorage`, no logging of data;
  - responses from an earlier session are discarded;
  - disclosed claims are cleared when access is revoked, expires or cannot be re-confirmed;
  - simulation is always labeled `SIMULATED — not on Zcash`.

An adversarial backend review was performed. Its findings, including a race between revocation and an in-flight verification, were fixed and have regression tests (see [`backend/README.md`](backend/README.md) §4). The integration review, including browser-level network capture, is recorded in [`backend/INTEGRATION_READINESS.md`](backend/INTEGRATION_READINESS.md).

## 12. Trust assumptions

- **Trusted issuer key management:**
  - issuer Ed25519 private keys are stored on the backend host's disk (no KMS/HSM);
  - there is no key rotation;
  - the issuer key registry is local to the backend, with no external accreditation list.
- **Backend:** trusted. It holds the AES key and the issuer keys and stores consent and revocation state. Revocation is centralized. Authorization guarantees hold only while the backend is intact and available.
- **Blockchain service:** trusted to report its `mode` and the memo contents truthfully. The backend validates response shapes, but cannot cryptographically prove that the service talks to Zcash. Anyone holding the transaction and, for shielded memos, the viewing key can re-check independently.
- **Private clinical notes:** encrypted with AES-256-GCM using one key held by the backend.
- **Public claims:** stored in plaintext in the database, readable by the operator.
- **Single-process safeguards:** the rate limiter and the anchoring lock are in memory, valid for one backend process only.
- **Metadata and correlation:**
  - the stable pseudonymous student ID in the signed payload lets colluding universities link presentations;
  - anchoring times and transaction patterns may reveal issuance activity.
- **Testnet:** testnet coins have no value, and testnet history may be reset. A testnet anchor is a demonstration, not durable evidence.
- **Simulation:** the simulator stores transactions in memory and proves nothing about Zcash. Its results are always labeled and never `VALID`.

## 13. Installation

Requirements:
- **Node.js ≥ 22.13** (tested on 26.13; on Node ≥ 25 see the note in §18), npm, git, openssl;
- Google Chrome, only for the Playwright browser tests.

```bash
git clone https://github.com/TOOleksandr-0101/MedSec.git
cd MedSec
git checkout main      # after PR #1 and PR #2 are merged (see note)
cd backend  && npm ci
cd ../frontend && npm ci
```

Note: until the pull requests are merged, `main` contains only the skeleton. To test the combined state locally (never push this branch):

```bash
git checkout -b local-integration origin/feature/api && git merge --no-ff origin/feature/ui
```

The blockchain service's dependencies will be installed from `blockchain/` (**PENDING**).

## 14. Environment configuration

Only the backend needs configuration; the frontend has no environment variables and no secrets. Generate local development secrets **without printing them**:

```bash
cd backend
cp .env.example .env
sed -i.bak \
  -e "s|^DATA_ENCRYPTION_KEY=.*|DATA_ENCRYPTION_KEY=$(openssl rand -base64 32)|" \
  -e "s|^BLOCKCHAIN_SERVICE_TOKEN=.*|BLOCKCHAIN_SERVICE_TOKEN=$(openssl rand -hex 32)|" \
  -e "s|^SEED_DEMO_PASSWORD=.*|SEED_DEMO_PASSWORD=Demo-$(openssl rand -hex 8)|" \
  .env && rm .env.bak
```

| Variable | Meaning |
|---|---|
| `DATA_ENCRYPTION_KEY` | 32 random bytes, base64 (required) |
| `SEED_DEMO_PASSWORD` | password for all demo accounts, ≥ 12 characters (required for seeding) |
| `BLOCKCHAIN_SERVICE_URL` / `BLOCKCHAIN_SERVICE_TOKEN` | blockchain service, default `http://localhost:4000`; the same token must be configured in the service |
| `BLOCKCHAIN_TIMEOUT_MS` / `BLOCKCHAIN_ANCHOR_TIMEOUT_MS` | status-read timeout (5 s) / anchor-submit timeout (60 s) |
| `ALLOWED_ORIGINS` | exact browser origins: `http://localhost:5173,http://127.0.0.1:5173` |

`backend/.env` is git-ignored; never commit it. An invalid configuration stops startup with a readable message that never prints secret values.

## 15. Database initialization

```bash
cd backend && npm run db:init
```

This creates `backend/data/medsec.sqlite` and the issuer key in `backend/keys/` (file mode `0600`), both git-ignored, and seeds the synthetic organizations and accounts. Re-running wipes the database and keeps the issuer key.

## 16. Running all three services

Use three terminals:

```bash
# 1. Blockchain service on :4000, ONE of:
cd backend && npm run blockchain:sim     # development simulator, NOT Zcash (verified)
#    genuine Zcash testnet: start the blockchain/ service (PENDING, see §19 "Genuine Zcash")

# 2. Backend on :3001
cd backend && npm run dev

# 3. Frontend on :5173
cd frontend && npm run dev
```

Open **http://localhost:5173**. Check `curl -s http://localhost:5173/api/health`:
- `"mode":"simulation"` means the simulator is running;
- `"reachable":false` means no blockchain service is running.

## 17. Demo account setup

`npm run db:init` creates these synthetic accounts. Their password is the `SEED_DEMO_PASSWORD` value in `backend/.env`; it is a local demo password generated on your machine.

| Email | Role | Organization |
|---|---|---|
| `clinic@medsec.demo` | clinic | Synthetic City Clinic No. 1 |
| `student@medsec.demo`, `student2@medsec.demo` | student | — |
| `university@medsec.demo` | university | Demo Technical University |
| `university2@medsec.demo` | university | Other Demo University (for unauthorized-access checks) |

## 18. Testing

```bash
cd backend && npm run typecheck && npm test       # 109 pass, 1 skipped (genuine Zcash e2e, opt-in)
cd ../frontend && npm run typecheck && npm test && npm run build
```

With all three services running, the real-backend tests are:

```bash
cd frontend
export MEDSEC_TEST_PASSWORD="$(grep '^SEED_DEMO_PASSWORD=' ../backend/.env | cut -d= -f2-)"
NODE_OPTIONS=--no-experimental-webstorage npm test    # 33 tests incl. DOM integration; the flag is needed on Node >= 25
npx playwright test                                   # Google Chrome; use a fresh demo database
```

**Last verified results**, on a fresh clone, Node 26.13, simulator (details in `backend/INTEGRATION_READINESS.md`):
- backend: 109 passed, 1 skipped;
- frontend: 33 passed;
- build: OK;
- `npm audit`: 0 vulnerabilities on both sides;
- Playwright: main workflow passed; the mobile scenario fails because of a known test-helper defect (fix requested); the testnet scenario was skipped.

The backend suite covers:
- valid, tampered (value, signature, salt, untrusted key), expired and revoked credentials;
- unauthorized universities; revoked and expired access;
- incorrect commitment and txid;
- missing, pending, simulated, malformed and unauthenticated blockchain responses;
- duplicate anchoring and concurrent revocation;
- private-data exposure in API responses, logs and blockchain traffic.

See [`backend/QA.md`](backend/QA.md) for the QA procedures.

The genuine Zcash acceptance test (**PENDING**; broadcasts one testnet transaction, only with the wallet owner's authorization):

```bash
cd backend && ZCASH_E2E=1 ZCASH_SERVICE_URL=http://localhost:4000 ZCASH_SERVICE_TOKEN=<token> npm run test:zcash
```

## 19. Demonstration walkthrough

**Local simulator demonstration (verified).** Start the three services as in §16, open http://localhost:5173, and:

1. **Clinic**: "Issue credential", then "View credential" → "Register commitment". The UI shows `SIMULATED — not on Zcash`.
2. **Student**: "Share access" with Demo Technical University; full name and fitness are mandatory.
3. **University**: "Review & verify" → "Verify credential" → amber `INDETERMINATE` (`BLOCKCHAIN_ANCHOR: SIMULATED`).
4. University: "Test modified credential" → red `INVALID`.
5. **Student**: "Revoke access" → the university loses access; the access history shows each event.

A scripted terminal version: `cd backend && npm run demo`.

**Genuine Zcash demonstration (PENDING).**
1. Start the `blockchain/` service on testnet with the same token (commands will come from `blockchain/`, not yet available).
2. The header must show `Zcash testnet`.
3. Run the same flow. The expected result is green `VALID` with 7 × PASS after ≥ 1 confirmation.

The three-minute video plan (8 scenes, timings, expected states, and an honest strategy for slow confirmations) is in [`backend/DEMO.md`](backend/DEMO.md) §4. Recovery steps are in §5 of the same file.

| # | Step | Expected (genuine Zcash) | With simulator (verified) |
|---|---|---|---|
| 1 | Clinic issues a signed credential | `201`, Ed25519 signature, commitment | same |
| 2 | Commitment registered | testnet txid, `confirmed` after ≥ 1 block | `SIMULATED — not on Zcash` |
| 3 | Student grants `holderName` + `fitForStudy` for 7 days | grant `active` | same |
| 4 | University verifies | **`VALID`**, 7 × PASS | `INDETERMINATE` (`SIMULATED`) |
| 5 | Private data hidden | no diagnoses in the presentation; private endpoint `403` | same |
| 6 | Modified claim | `INVALID` (`DISCLOSURE_INTEGRITY: FAIL`) | same |
| 7 | Student revokes; university retries | presentation `403`; old copy `INVALID` (`ACCESS_GRANT: FAIL`) | same |

**Troubleshooting**

| Problem | Fix |
|---|---|
| Login fails with "origin not allowed" | Open `http://localhost:5173`, or set `ALLOWED_ORIGINS` as in §14 and restart the backend |
| Header: "Blockchain service disconnected" | Start the service on `:4000`; check URL and token |
| `Invalid environment configuration` at startup | Re-run the §14 commands; the key must be base64 of 32 bytes |
| Every call returns `401` after login | Use `NODE_ENV=development` locally (a `Secure` cookie is dropped over HTTP) |
| Port in use | Stop the other process on 5173/3001/4000 |
| Frontend DOM test: `Cannot read properties of undefined (reading 'length')` | On Node ≥ 25, use `NODE_OPTIONS=--no-experimental-webstorage` |

More cases are listed in [`backend/DEMO.md`](backend/DEMO.md) §5.

## 20. Known limitations

- **PENDING:** genuine Zcash integration. Without it, no verification can be `VALID`.
- Not zero-knowledge and not SD-JWT: disclosed claims are revealed in full.
- Already-disclosed data cannot be remotely erased; revocation is centralized and off-chain.
- Public claim values are stored in plaintext; only private clinical data is encrypted.
- One AES key and the issuer keys are stored on disk, with no rotation.
- The backend and the blockchain service are trusted parties (§12).
- The rate limiter, the anchoring lock and the UI's ambiguous-anchor guard are local (one process, one browser tab).
- Metadata and correlation risks, as described in §12.
- Node.js 22.13, the declared minimum, has not been tested by QA; Node 24 (frontend developer) and Node 26 have.

## 21. AI assistance disclosure

- **Built during the Build Weekend**, starting 2026-12-19. No pre-existing project code.
- **Backend, API contract, tests and documentation:** significant parts were written with an AI coding assistant (Claude, Anthropic) under the team's direction, then reviewed and tested by the team. AI-assisted adversarial security and integration reviews were also performed (see pull requests #1 and #2).
- **Frontend code, styling and tests:** created with OpenAI Codex under the team's direction (per [`frontend/README.md`](frontend/README.md)).
- The team is responsible for understanding and defending all code.

## 22. Third-party dependencies and attribution

| Part | Runtime | Development |
|---|---|---|
| Backend | express, helmet, cors, cookie-parser, zod (MIT) | tsx, vitest, supertest, @types/* (MIT), typescript (Apache-2.0) |
| Frontend | react, react-dom, react-router-dom (MIT), lucide-react (ISC) | vite, @vitejs/plugin-react, tailwindcss, @tailwindcss/vite, vitest, @testing-library/*, jsdom (MIT), typescript, @playwright/test (Apache-2.0) |

- Node.js built-ins are used for cryptography and SQLite.
- **Data:** synthetic only. Organization and person names are fictional. No patient data, photographs or external analytics are used.

## 23. Component implementation status

Labels: **PASS** verified · **SIMULATED** verified only against the simulator · **PENDING** awaiting implementation or verification.

| Component | Location / branch | Status | Evidence |
|---|---|---|---|
| Backend API, database, auth, credentials, consent, verification | `backend/` · `feature/api` (PR #1) | **PASS** | 109 tests; fresh-clone install; `npm audit` 0 |
| Shared API contract | `docs/api.md` · `feature/api` | **PASS** | v0.4.1; backend 20/20 endpoints; frontend types match |
| Frontend web UI (3 role workspaces) | `frontend/` · `feature/ui` (PR #2) | **PASS** (build, unit, DOM) / **SIMULATED** (end to end) | 33 tests; Playwright main workflow in Chrome; network capture clean |
| Frontend ↔ backend integration | Vite proxy, cookie session | **SIMULATED** | all 7 demo steps in the browser with the simulator |
| Backend ↔ blockchain service client | `backend/src/services/blockchain-client.ts` | **PASS** (HTTP) / **SIMULATED** (end to end) | simulator and failure modes (timeout, refused, 503, malformed, wrong token) |
| **Genuine Zcash integration** (testnet transaction with the commitment memo) | `blockchain/` · `feature/zcash` | **PENDING** | branch not pushed; `npm run test:zcash` prepared and skipped |
| Blockchain simulator (development only) | `backend/scripts/blockchain-simulator.ts` | **SIMULATED** | always `mode: "simulation"`, results `INDETERMINATE`, never `VALID` |

## License

**PENDING (team decision).** No license has been chosen for the repository yet. `backend/package.json` currently declares MIT; `frontend/package.json` declares none.

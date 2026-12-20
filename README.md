# MedSec

**Share proof of medical fitness, not your medical record.** Privacy-preserving medical credentials with student-controlled disclosure and commitments registered in shielded Zcash testnet transactions.

Zcash Build Weekend Kazakhstan 2026 · Category: **Records & Verification**

> ⚠️ Hackathon prototype. All medical data is **synthetic**. MedSec is not production-ready, not zero-knowledge, not fully decentralized, and makes no claim of compliance with HIPAA, GDPR, Kazakhstan medical or personal-data regulations, or any other legal framework.

**Evidence labels used in this README:**
- **VERIFIED**: executed or checked directly by the integration lead;
- **DOCUMENTED BY TEAM**: recorded by the responsible developer in the repository, and the evidence document was inspected;
- **NOT TESTED**: not executed for the combined release.

The code lives on three branches (pull requests #1–#3) until the coordinated merge into `main`. The final merged `main` has **not** been tested yet.

## Contents

1. [Team](#1-team)
2. [Project description](#2-project-description)
3. [Zcash integration](#3-zcash-integration)
4. [Architecture](#4-architecture)
5. [Privacy and security](#5-privacy-and-security)
6. [Installation](#6-installation)
7. [Running the project](#7-running-the-project)
8. [Testing](#8-testing)
9. [Demonstration](#9-demonstration)
10. [Project limitations](#10-project-limitations)
11. [Roadmap (future work, not implemented)](#11-roadmap-future-work-not-implemented)
12. [AI assistance disclosure](#12-ai-assistance-disclosure)
13. [Dependencies and attribution](#13-dependencies-and-attribution)
14. [License](#14-license)

## 1. Team

| Name | Role | Branch / scope | GitHub (PR author) |
|---|---|---|---|
| **PENDING: team to add** | Backend, database, security, API contract, integration and QA | `feature/api`: `backend/`, `docs/api.md`, root docs | `TOOleksandr-0101` (PR #1) |
| **PENDING: team to add** | Frontend | `feature/ui`: `frontend/` | `narminak` (PR #2) |
| **PENDING: team to add** | Zcash integration and wallet operation | `feature/zcash`: `blockchain/` | `45fe-cpu` (PR #3) |

## 2. Project description

**Problem.** University admission in Kazakhstan requires a medical certificate (similar to form 086/u). Today the student hands over the whole document, including diagnoses, physician notes and date of birth, although the admissions office only needs to know *whose* certificate it is and whether the student is *fit for study*. Paper and PDF certificates are also easy to alter and hard to check.

**Who it is for.**

| Role | Responsibilities | Access boundary |
|---|---|---|
| **Clinic** (issuer) | Issues and signs credentials, registers their commitment, can revoke a credential | Sees credentials it issued, including private data. Sees only its own staff's audit events, not where the student applied |
| **Student** (holder) | Chooses which claims to share, with which university and for how long; can revoke access | Sees own credentials, own private data and the full access history of their data |
| **University** (verifier) | Retrieves the authorized presentation and verifies it | Sees **only** the claims the student granted, only while the grant is active. Never sees private clinical data |

**How it works** (this matches the implementation):

1. The clinic issues a digitally signed synthetic credential:
   - each public claim is replaced in the signed payload by a salted SHA-256 digest;
   - private clinical data is encrypted (AES-256-GCM);
   - the payload is signed with Ed25519.
2. The backend computes the commitment: `SHA-256(canonical signed payload)`.
3. On the clinic's request, the commitment is registered through a **shielded Zcash testnet transaction** whose memo is `MEDSEC1:<commitment>`.
4. The student selects the claims to disclose. `holderName` and `fitForStudy` are mandatory; the other three are optional.
5. The student grants time-limited access (1–90 days) to one university.
6. The university retrieves the presentation: the granted claim values with their salts, and the signed payload.
7. The university submits it for verification. The backend runs **seven checks** and returns `VALID`, `INVALID` or `INDETERMINATE`.
8. A modified claim is rejected (`INVALID`).
9. The student can revoke access. Future retrieval and verification then fail. Already disclosed data cannot be erased.

More background is in [`docs/PRODUCT.md`](docs/PRODUCT.md).

## 3. Zcash integration

### Why Zcash, and what each mechanism contributes

| Mechanism | What it gives MedSec | What it does **not** do |
|---|---|---|
| **Digital signature** (Ed25519, trusted issuer key registry) | Ed25519 signatures verify that a credential was signed by the holder of a trusted issuer key and that the signed payload has not been modified | It does not prove medical accuracy |
| **Cryptographic commitment** (`SHA-256` of the canonical payload) | A compact fingerprint of exactly one credential version; salted digests and a random nonce prevent guessing | It does not encrypt anything; on its own it is just a hash |
| **Shielded Zcash memo** | A confirmed commitment provides evidence that the corresponding committed data existed by the time of blockchain inclusion, subject to the commitment scheme and verification assumptions. Because the memo is shielded, public observers do not get a plaintext comparison target, unlike a hash on a transparent chain | It does not establish medical accuracy or current access authorization. It does not replace a trusted issuer or backend authorization, and it does not stop an issuer from anchoring another version |
| **Selective disclosure** (salted claim hashes) | Salted claim hashes allow selected claims to be disclosed and verified without revealing every undisclosed claim value | Hiding of disclosed values. It is not automatically equivalent to a zero-knowledge proof, and it is not a standards-compliant SD-JWT implementation |
| **Backend authorization** | The backend enforces access permissions, credential status, expiration and revocation | These guarantees depend on the integrity and availability of the backend |
| **Revocation** | Prevents future authorized retrieval and verification according to backend policy | It cannot remotely erase previously disclosed information |

The mechanisms complement each other:
- the signature answers *who issued it, and is it unchanged*;
- the Zcash commitment answers *did this exact version exist by block time*, recorded outside the operator's database;
- the backend answers *is this university allowed to see it now*.

More detail: [`blockchain/WHY_ZCASH.md`](blockchain/WHY_ZCASH.md).

### Tools and protocols

- A separate blockchain service (`blockchain/`, Node.js) implements the contract in [`docs/api.md`](docs/api.md) §5 (`GET /health`, `POST /anchors`, `GET /anchors/:txid`, `X-Service-Token`).
- **Transaction:** a shielded self-transfer of 0.0001 TAZ with the memo `MEDSEC1:<64 hex>`.
- **Read-back:** the commitment is read back from the decrypted memo and compared with the commitment the backend recomputes from the presented payload.
- **Testnet adapter used for the evidence:** a macOS arm64 light-wallet adapter (ZODL 8.2.1, lightwalletd gRPC, NU8 transaction format). See [`blockchain/light/README.md`](blockchain/light/README.md).
- **Alternative adapter:** `zcashd` RPC (`z_sendmany` with `FullPrivacy`, read-back via `z_viewtransaction`). Its offline tests pass; it was **NOT TESTED** live.
- **Duplicate-broadcast protection:**
  - the service persists a reservation before sending;
  - a repeated request for the same commitment returns the saved txid;
  - an ambiguous timeout is never retried automatically (backend `503 … may still have been broadcast`);
  - the service starts read-only unless the wallet owner sets a one-time approval ID.

### Genuine Zcash testnet evidence

Primary source: [`blockchain/TESTNET_EVIDENCE.md`](blockchain/TESTNET_EVIDENCE.md), recorded by the blockchain developer on 2026-12-20.

| | Acceptance test transaction (B2) | Persistent demo credential transaction |
|---|---|---|
| Purpose | One-time `npm run test:zcash` acceptance run (in-memory backend; that credential no longer exists) | Anchor of the synthetic credential used for the browser demo (persistent SQLite on the team's prepared Mac) |
| Transaction ID | `0bee8b1b1594de2d07fa63b90662dfc43ea58d4989048ba9019e814b8f8cef93` | `9184a74472f75d3df0f0f9c2ae0f3a9e574c6dc7fd315da32ade880e87a00673` |
| Network / mode | testnet / `zcash-testnet` | testnet / `zcash-testnet` |
| Block | 4765778 (2026-12-20 12:00:16 UTC) | 4765836 |
| Memo read-back = issued commitment | yes: DOCUMENTED BY TEAM | yes: DOCUMENTED BY TEAM |
| Verification result | `VALID`, `BLOCKCHAIN_ANCHOR: PASS`; modified disclosure and revoked grant → `INVALID`: DOCUMENTED BY TEAM | `VALID` with all seven checks PASS after a backend restart; Chrome `real-testnet.spec.ts` passed with zero anchor POSTs: DOCUMENTED BY TEAM |
| Measured latency | Not available separately (test runner total 93.76 s) | Submission → HTTP 202: 2.496 s. First observed confirmation 41.806 s after 202 (includes service restart, sync and 5 s polling) |
| Public inclusion | **VERIFIED** (2026-12-20, public testnet explorer, read-only): found at block 4765778, labeled shielded | **VERIFIED** (same method): found at block 4765836, labeled shielded |

Notes:
- An explorer shows only that a shielded transaction exists. It **cannot** show the memo. The commitment comparison relies on the wallet holder's decryption, performed by the blockchain service.
- The blockchain developer's read-only D1 check (2026-12-20 17:00 UTC) used one lightwalletd server, not a full node. It found both transactions with 699 and 641 confirmations and matched both memos against the stored registrations.
- After the runs, the service was returned to read-only mode. No wallet material, viewing keys or service tokens are in this repository.

## 4. Architecture

```mermaid
flowchart LR
  subgraph Users["Browsers (untrusted clients)"]
    C["Clinic"]
    S["Student"]
    U["University"]
  end
  subgraph App["MedSec operator (trusted)"]
    FE["frontend/ — React SPA<br/>Vite dev server :5173, proxy /api"]
    BE["backend/ — Express :3001<br/>auth · RBAC · consent · 7-check verification"]
    DB[("SQLite<br/>credentials, grants, audit<br/>private data AES-256-GCM")]
    K[["Issuer Ed25519 keys<br/>on disk, chmod 600"]]
    BE --- DB
    BE --- K
  end
  subgraph Chain["Blockchain service operator (trusted for mode and memo read-back)"]
    BS["blockchain/ service :4000<br/>wallet adapter, anchor registry"]
  end
  Z[("Zcash testnet<br/>shielded tx, memo MEDSEC1:&lt;commitment&gt;")]
  C & S & U -- "HTTP + HttpOnly session cookie" --> FE
  FE -- "/api (same origin)" --> BE
  BE -- "commitment only + X-Service-Token" --> BS
  BS -- "send / read back via lightwalletd" --> Z
```

- **Backend:** the single authority for authentication, authorization, consent and verification.
- **Blockchain service:** receives only the commitment. It never receives claims, names or private data.
- **Development simulator:** a simulator (`backend/scripts/blockchain-simulator.ts`, `mode: "simulation"`) can replace the blockchain service. It never yields `VALID`.

### Verification sequence

```mermaid
sequenceDiagram
  participant U as University (browser)
  participant B as Backend
  participant D as SQLite
  participant S as Blockchain service
  participant Z as Zcash testnet
  U->>B: GET /api/grants/:id/presentation (session cookie)
  B->>D: grant active, for caller's university, not expired?
  B-->>U: signed payload + granted claims and salts only
  U->>B: POST /api/verifications {presentation}
  B->>D: pre-check ACCESS_GRANT (if FAIL: other checks SKIPPED, no blockchain call)
  B->>S: GET /anchors/:txid (X-Service-Token)
  S->>Z: read transaction, decrypt memo (wallet)
  S-->>B: mode, network, confirmations, memo commitment
  B->>B: memo commitment = SHA-256(canonical payload) = stored commitment?
  B->>D: re-read grant and revocation state (no await after this point)
  B->>B: Ed25519 signature (registry key), disclosure policy, salted digests, expiry
  B-->>U: VALID / INVALID / INDETERMINATE + 7 checks (stored in verification history)
```

### The seven verification checks

The names and semantics below are taken from `backend/src/services/verification.ts`. Result rules:
- any `FAIL` → `INVALID`;
- otherwise any `UNAVAILABLE`, `SIMULATED` or `SKIPPED` → `INDETERMINATE`;
- all `PASS` → `VALID`.

| # | Check | What is verified | Why it matters | On failure |
|---|---|---|---|---|
| 1 | `ACCESS_GRANT` | The grant exists, belongs to the caller's university, is not revoked or expired *at this request*, and matches the credential ID | Consent is enforced on every verification | `FAIL` → `INVALID`; checks 2–7 `SKIPPED` |
| 2 | `ISSUER_SIGNATURE` | The Ed25519 signature over the canonical payload, using the key from the backend's own issuer registry (never a key from the presentation) | Authenticity of the issuer and integrity of the signed payload | `FAIL` → `INVALID` |
| 3 | `DISCLOSURE_POLICY` | Exactly the claims granted by the student are disclosed, including both mandatory claims | Prevents over- or under-disclosure | `FAIL` → `INVALID` |
| 4 | `DISCLOSURE_INTEGRITY` | `SHA-256(canonical([salt, name, value]))` of every disclosed claim equals its signed digest | Detects modified claim values | `FAIL` → `INVALID` |
| 5 | `EXPIRATION` | The credential is not past `expiresAt` | Stale certificates are rejected | `FAIL` → `INVALID` |
| 6 | `REVOCATION` | The issuer has not revoked the credential | The clinic can withdraw a credential issued in error | `FAIL` → `INVALID` |
| 7 | `BLOCKCHAIN_ANCHOR` | Real Zcash mode, ≥ 1 confirmation, the memo commitment read back by the service equals the hash of the presented payload and the stored commitment, same txid, unchanged mode | Independent evidence that this exact version was registered | Mismatch → `FAIL` (`INVALID`); pending or unreachable → `UNAVAILABLE`; simulator → `SIMULATED` (`INDETERMINATE`) |

## 5. Privacy and security

### Who can see what

| Information | Clinic | Student | University | Backend operator | Blockchain service | Public chain observers |
|---|---|---|---|---|---|---|
| Granted claim values | ✓ (issuer) | ✓ | ✓ while the grant is active | ✓ (plaintext in DB) | ✗ | ✗ |
| Undisclosed claim values | ✓ | ✓ | ✗ (only salted digests) | ✓ | ✗ | ✗ |
| Clinical notes, diagnoses, physician | ✓ | ✓ | ✗ (`403`) | ✓ (encrypted at rest, key on server) | ✗ | ✗ |
| Credential signature and signed payload | ✓ | ✓ | ✓ (in the presentation) | ✓ | ✗ | ✗ |
| Commitment | ✓ | ✓ | ✓ (derivable from the payload) | ✓ | ✓ | ✗ (inside the encrypted memo) |
| Access grants (who, which claims, until when) | ✗ | ✓ | own grants only | ✓ | ✗ | ✗ |
| Transaction ID, block, confirmations | ✓ | ✓ | ✓ (in the verification result) | ✓ | ✓ | ✓ (a shielded transaction exists, with time and fee) |
| Shielded memo contents | ✗ | ✗ | ✗ | ✗ | ✓ (wallet / viewing-key holder) | ✗ |

Shielding hides the memo, but it does **not** remove all metadata. The existence, timing and fee of each transaction are public. A stable pseudonymous student ID in the signed payload lets colluding universities link presentations.

### Security controls (implemented)

- **Authentication:** scrypt password hashing; server-side sessions (`HttpOnly`, `SameSite=Strict`, only the token hash is stored, 8 h absolute / 60 min idle).
- **Authorization:**
  - CSRF protection by an exact `Origin` allow-list plus JSON-only bodies;
  - role and object-level authorization on the server (foreign objects → `404`);
  - student ownership of credentials and grants enforced server-side.
- **Data handling:** strict input validation; safe error envelopes; `Cache-Control: no-store`; an enum-only audit log with no claim values.
- **Cryptography:** only Node.js `crypto` primitives (Ed25519, SHA-256, AES-256-GCM, scrypt, CSPRNG). No custom cryptographic algorithms.
- **Frontend:** no `localStorage`, no data logging; responses from earlier sessions are discarded; disclosed claims are cleared on revocation, expiry or loss of connection; simulation is always labeled `SIMULATED — not on Zcash`.
- **Reviews:**
  - an adversarial backend review: findings fixed with regression tests;
  - an integration privacy review: a browser network capture and log/DB scans with a unique synthetic marker found no private data outside the holder's own view.

  Details: [`backend/INTEGRATION_READINESS.md`](backend/INTEGRATION_READINESS.md).

### Trust assumptions

- **Clinic:** trusted to issue truthful medical information. MedSec proves origin and integrity, not medical truth.
- **Backend operator:**
  - holds the AES key and the issuer private keys (on disk, no KMS/HSM, no rotation);
  - runs the issuer registry;
  - decides consent, expiry and revocation centrally.
- **Blockchain service operator:** trusted to report its `mode` and the memo contents truthfully. The backend validates every response but cannot itself prove that the service read Zcash.
- **Chain data source:** the evidence used one lightwalletd server, not full-node validation.
- **Single-process safeguards:** the rate limiter and the backend's in-flight anchor lock are in memory, valid for one process. The service's reservation registry assumes one intact database per wallet.
- **Testnet:** testnet coins have no value, and testnet history may be reset.

## 6. Installation

**Prerequisites:**
- Node.js **≥ 22.13** (tested on 22.22 by the blockchain developer, on 24 by the frontend developer and on 26.13 by QA);
- npm, git, openssl;
- Google Chrome, only for Playwright tests.

**Dependencies:** installed by `npm ci` per package (§13). The blockchain service uses only Node built-ins; the light adapter needs `npm ci` in `blockchain/light`, plus Xcode Command Line Tools on macOS.

```bash
git clone https://github.com/TOOleksandr-0101/MedSec.git
cd MedSec
git checkout main                       # after the coordinated merge of PRs #1–#3
cd backend  && npm ci
cd ../frontend && npm ci
```

Until the merge, `main` contains only the skeleton. A local combined checkout (never push it):

```bash
git checkout -b local-integration origin/feature/zcash   # contains feature/api
git merge --no-ff origin/feature/ui
```

## 7. Running the project

### 7.1 Local demonstration with the simulator (anyone, no wallet, no funds)

```bash
cd backend
cp .env.example .env
# generate local development secrets without printing them
sed -i.bak \
  -e "s|^DATA_ENCRYPTION_KEY=.*|DATA_ENCRYPTION_KEY=$(openssl rand -base64 32)|" \
  -e "s|^BLOCKCHAIN_SERVICE_TOKEN=.*|BLOCKCHAIN_SERVICE_TOKEN=$(openssl rand -hex 32)|" \
  -e "s|^SEED_DEMO_PASSWORD=.*|SEED_DEMO_PASSWORD=Demo-$(openssl rand -hex 8)|" \
  .env && rm .env.bak
npm run db:init      # ⚠️ DESTRUCTIVE: wipes and re-seeds the database in DATABASE_PATH. Use only on a fresh, local DB
```

Then use three terminals:

```bash
cd backend  && npm run blockchain:sim   # :4000 — development simulator, NOT Zcash
cd backend  && npm run dev              # :3001
cd frontend && npm run dev              # :5173
```

- **Open:** http://localhost:5173.
- **Health check:** `curl -s http://localhost:5173/api/health` should show `"mode":"simulation"`.
- **Demo accounts:** the password is `SEED_DEMO_PASSWORD` in `backend/.env` (`grep '^SEED_DEMO_PASSWORD=' backend/.env`).

| Email | Role |
|---|---|
| `clinic@medsec.demo` | clinic (Synthetic City Clinic No. 1) |
| `student@medsec.demo`, `student2@medsec.demo` | student |
| `university@medsec.demo` | university (Demo Technical University) |
| `university2@medsec.demo` | university (Other Demo University) |

In this mode every verification ends `INDETERMINATE` (`BLOCKCHAIN_ANCHOR: SIMULATED`), by design.

### 7.2 Genuine Zcash testnet demonstration (wallet owner only)

A genuine run needs a synced testnet wallet controlled by the team's wallet owner. **Judges do not need to spend funds or run a wallet:**
- the two confirmed transactions above can be checked on any testnet explorer;
- the live `VALID` verification of the persistent demo credential is shown in the demo video.

- **Prepared demo machine:** follow [`blockchain/DEMO_HANDOFF.md`](blockchain/DEMO_HANDOFF.md). It covers the read-only preflight (`node --experimental-strip-types preflight.mjs`), read-only service startup and reuse of the confirmed demo credential.
- **New installation:**
  - light adapter: [`blockchain/light/README.md`](blockchain/light/README.md);
  - or `zcashd` RPC (`cd blockchain && node start.mjs`, configuration injected privately) per [`blockchain/README.md`](blockchain/README.md).
- **Backend:** point `BLOCKCHAIN_SERVICE_URL` at the service, with the same `BLOCKCHAIN_SERVICE_TOKEN`. `GET /api/health` must report `"mode":"zcash-testnet"`.
- **Broadcasting:** the service is read-only unless the wallet owner sets a one-time approval ID. Never run `npm run test:zcash` or anchor POSTs without the owner's explicit authorization, and never reset the anchor registry to retry.

### Troubleshooting

| Problem | Fix |
|---|---|
| Login fails with "origin not allowed" | Open `http://localhost:5173`; `ALLOWED_ORIGINS` must contain the browser's origin |
| Header shows "Blockchain service disconnected" | Start the service on `:4000`; check URL and token |
| `Invalid environment configuration` at startup | Re-run the secret generation; the key must be base64 of 32 bytes |
| Every call returns `401` after login | Use `NODE_ENV=development` locally (a `Secure` cookie is dropped over HTTP) |
| Anchor returns `503 … may still have been broadcast` | Do **not** retry. The wallet owner reconciles first |
| Port in use | Never take over a port used by the running demo; stop only your own processes |

More cases: [`backend/DEMO.md`](backend/DEMO.md) §5.

## 8. Testing

```bash
cd backend && npm run typecheck && npm test        # unit + HTTP integration, in-memory DB and test doubles
cd ../frontend && npm run typecheck && npm test && npm run build
cd ../blockchain && node --test *.test.mjs         # offline: fake RPC, temporary SQLite, no network
```

With the local simulator stack of §7.1 running:

```bash
cd frontend
export MEDSEC_TEST_PASSWORD="$(grep '^SEED_DEMO_PASSWORD=' ../backend/.env | cut -d= -f2-)"
npm test              # adds the real-backend DOM integration test
npx playwright test   # Chrome; the real-testnet scenario runs only with MEDSEC_REAL_TESTNET=1
```

**Results on the combined branches** (QA, VERIFIED 2026-12-20, Node 26.13, macOS; `feature/zcash` `2280fe9` only adds documentation to the tested `c7ac43c`):
- disposable local merge `aee8fc8` of `feature/zcash` `c7ac43c` (which contains `feature/api` `2f2949a`) and `feature/ui` `91d71aa`;
- isolated database, keys and secrets; simulator only.

| Suite | Passed | Failed | Skipped | Notes |
|---|---:|---:|---:|---|
| Backend `npm test` | 109 | 0 | 1 | the skipped test is the genuine Zcash e2e (opt-in, broadcasts) |
| Backend `typecheck`, `npm audit` | ✓ | — | — | 0 errors, 0 vulnerabilities |
| Blockchain `node --test *.test.mjs` | 20 | 0 | 0 | offline fixtures only |
| Frontend `npm test` (no backend) | 40 | 0 | 1 | DOM integration skipped without a password |
| Frontend `npm test` (live simulator stack) | 41 | 0 | 0 | |
| Frontend `typecheck`, `build`, `npm audit` | ✓ | — | — | 0 errors, build OK, 0 vulnerabilities |
| Playwright (Chrome, simulator) | 2 | 0 | 1 | desktop workflow + mobile; real-testnet scenario skipped |
| Browser network privacy capture (QA-only spec) | 1 | 0 | 0 | no private data in 27 API responses outside the holder's own `/private` view |

**How to read the numbers:**
- **Automated tests defined in the repository:** 110 backend (Vitest), 20 blockchain (`node:test`), 41 frontend (Vitest), and 3 Playwright scenarios.
- **Of the 171 Vitest/`node:test` tests**, 170 passed and 1 was skipped. The skipped one is the opt-in genuine Zcash e2e test, which broadcasts a transaction.
- **Playwright:** the 2 simulator scenarios passed. The real-testnet scenario was skipped here; it was run by the team (§3).
- **The network privacy capture** was an additional QA-only Playwright spec. It is not part of the repository and is not counted above.

**Genuine Zcash acceptance** (`npm run test:zcash`, which broadcasts a transaction): 1/1 passed on 2026-12-20 (DOCUMENTED BY TEAM, see §3). QA did **not** re-run it, because it spends testnet funds.

## 9. Demonstration

Three-minute video plan, with timings, expected states and the honest strategy for pre-recorded blockchain evidence: [`backend/DEMO.md`](backend/DEMO.md) §4.

| Time | Scene |
|---|---|
| 0:00–0:20 | Problem: admission needs proof of fitness, not diagnoses |
| 0:20–0:45 | Clinic issues a signed synthetic credential; commitment shown |
| 0:45–1:10 | Genuine Zcash registration evidence of the persistent demo credential (confirmed earlier; labeled as such) |
| 1:10–1:40 | Student shares 2 of 5 claims with one university, time-limited |
| 1:40–2:10 | University verifies: `VALID`, seven checks PASS incl. `BLOCKCHAIN_ANCHOR` |
| 2:10–2:30 | Modified claim → `INVALID` |
| 2:30–2:45 | Student revokes → university loses access |
| 2:45–3:00 | What is private, what is trusted, limitations |

## 10. Project limitations

**Incomplete features:**
- the alternative `zcashd` adapter was not tested live;
- no production key management or rotation;
- no institutional onboarding or issuer accreditation;
- the final merged `main` has not been tested yet.

**Known issues and limitations:**
- Not zero-knowledge and not SD-JWT: disclosed claims are revealed in full.
- Previously disclosed information cannot be remotely erased. Revocation is centralized and off-chain.
- Public claim values are stored in plaintext in the database; only private clinical data is encrypted.
- Issuer keys and the AES key are stored on disk, with no rotation.
- The backend and the blockchain service are trusted parties (§5).
- **Single-process safeguards:** the rate limiter, the backend anchor lock and the UI's ambiguous-anchor guard are local.
- **Metadata:** transaction timing is public; a stable student pseudonym allows correlation by colluding verifiers.
- **Testnet:** no real value; history may reset. The genuine evidence used one lightwalletd server.
- **Demo credential:** the persistent demo credential exists only on the team's prepared machine; it cannot be reproduced without the wallet owner.
- **Node 22.13:** the backend suite has not been run on exactly Node 22.13 by QA; the blockchain service was tested on Node 22.22.

## 11. Roadmap (future work, not implemented)

- **Key management:** production issuer key management (HSM/KMS), key rotation and a published issuer registry.
- **Operational security:** separated services, monitoring, backup of the anchor registry and incident response.
- **Institutional onboarding:** clinic accreditation and university onboarding.
- **Assurance:** an independent security review.
- **Scalable infrastructure:** authorization and revocation infrastructure beyond a single SQLite process.
- **Privacy improvements:** per-verifier pseudonyms or zero-knowledge predicates (e.g. "fit for study") instead of full claim disclosure.
- **Legal:** legal and regulatory review (medical data and personal-data law in Kazakhstan) before any real-patient use.

## 12. AI assistance disclosure

- **Built during the Build Weekend**, starting 2026-12-19. No pre-existing project code.
- **Backend, API contract, tests and most documentation:** significant parts were generated with an AI coding assistant (Claude, Anthropic) under the backend developer's direction, then run, tested and reviewed. The same assistant performed:
  - an adversarial security review;
  - integration QA (code review, debugging, test design, isolated test runs);
  - the frontend review comments on PR #2.
- **Frontend code, styling and tests:** created with OpenAI Codex under the frontend developer's direction (per [`frontend/README.md`](frontend/README.md)).
- **Blockchain service, wallet adapter integration, tests, validation tooling and documentation:** significant parts were developed with OpenAI Codex under team direction. Codex also assisted with debugging, executing checks and summarizing evidence (per [`blockchain/README.md`](blockchain/README.md)).
- **Human responsibilities:**
  - architecture and scope decisions;
  - running and approving tests;
  - wallet operation and authorization of every testnet transaction;
  - merge decisions;
  - the demonstration.

  Not every AI-generated line was individually reviewed by a human; the team relies on the automated tests and the reviews described above, and is responsible for explaining all code.

## 13. Dependencies and attribution

| Part | Runtime | Development |
|---|---|---|
| Backend | express, helmet, cors, cookie-parser, zod (MIT) | tsx, vitest, supertest, @types/* (MIT); typescript (Apache-2.0) |
| Frontend | react, react-dom, react-router-dom (MIT); lucide-react (ISC) | vite, @vitejs/plugin-react, tailwindcss, @tailwindcss/vite, vitest, @testing-library/*, jsdom (MIT); typescript, @playwright/test (Apache-2.0) |
| Blockchain service | Node.js built-ins (`node:sqlite`, `node:http`, `crypto`) | `node:test` |
| Light adapter (`blockchain/light`) | @grpc/grpc-js, @grpc/proto-loader (Apache-2.0); lightwalletd protocol definitions `*.proto` (© The Zcash developers, MIT); ZODL 8.2.1 wallet tooling (installed separately) | — |

Cryptography and SQLite come from Node.js built-ins. All data is synthetic; organization and person names are fictional.

## 14. License

**PENDING: team decision.** No license has been chosen for the repository yet. `backend/package.json` declares MIT, and the frontend and blockchain packages declare none. Third-party components keep their own licenses (§13).

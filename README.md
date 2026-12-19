# MedSec

**Privacy-preserving medical credential exchange, anchored on Zcash.**

Zcash Build Weekend Kazakhstan 2026 · Category III: Records & Verification

> ⚠️ Hackathon prototype. All patient data is **synthetic**. MedSec is not production-ready and makes no claim of compliance with HIPAA, GDPR, Kazakhstan medical or personal-data regulations, or any other legal framework.

## Component status

Status labels: **PASS** verified · **SIMULATED** verified only against a simulator · **PENDING** awaiting implementation or verification.

| Component | Location / branch | Status | Evidence |
|---|---|---|---|
| Backend API, database, auth, credentials, consent, verification | `backend/` · `feature/api` | **PASS** | 109 automated tests pass; clean install from a fresh clone; `npm audit`: 0 vulnerabilities |
| Shared API contract | `docs/api.md` · `feature/api` | **PASS** | v0.4.1; 20/20 endpoints match the implementation |
| Backend ↔ blockchain service client | `backend/src/services/blockchain-client.ts` | **PASS** (HTTP) / **SIMULATED** (end to end) | Tested against the simulator and failure modes (timeout, refused connection, 503, malformed responses, wrong token) |
| **Real Zcash integration** (testnet transaction carrying the commitment memo) | `blockchain/` · `feature/zcash` | **PENDING** | Not yet implemented or verified. The acceptance test `npm run test:zcash` is prepared and skipped |
| **Frontend** web UI | `frontend/` · `feature/ui` | **PENDING** | Not yet merged or verified |
| Blockchain simulator (development only) | `backend/scripts/blockchain-simulator.ts` | **SIMULATED** | Always reports `mode: "simulation"`; verification shows `SIMULATED` → `INDETERMINATE`, never `VALID` |

Until the real Zcash service is merged and verified, MedSec **cannot** produce a `VALID` verification. This is intentional: an unavailable, unconfirmed, or simulated blockchain check is never treated as success.

---

## 1. Overview

MedSec lets a clinic issue a digitally signed medical fitness credential. The student controls which university sees which claims and for how long. The university verifies the credential without ever receiving private clinical information. A salted commitment to each credential is registered on Zcash.

## 2. Team

| Responsibility | Branch | Scope |
|---|---|---|
| Frontend | `feature/ui` | `frontend/`: clinic, student and university screens |
| Backend, database, security, API contract, integration/QA | `feature/api` | `backend/`, `docs/api.md` |
| Zcash integration | `feature/zcash` | `blockchain/`: anchoring service per `docs/api.md` §5 |

Three Software Engineering students. Each developer works only in their own branch and directory. Changes reach `main` through reviewed pull requests, and interface changes go through `docs/api.md` first.

## 3. Problem and target users

University admission requires a medical certificate (similar to form 086/u in Kazakhstan). Today the student hands over the whole document, including diagnoses, physician notes and date of birth. The admissions office only needs to know **whose** certificate it is and whether the student is **fit for study**.

| User | Need |
|---|---|
| **Clinic** | Issue certificates that cannot be silently altered after issuance |
| **Student** | Share only what is necessary, with a chosen university, for a limited time, revocably |
| **University** | Check authenticity, integrity, validity and consent without handling sensitive health data |

## 4. Solution

1. The clinic issues a credential. Each public claim is replaced in the signed payload by a salted SHA-256 digest, private clinical data is encrypted (AES-256-GCM), and the payload is signed with Ed25519.
2. A commitment, `SHA-256(canonical payload)`, is registered on Zcash. Nothing else goes on-chain.
3. The student grants a university access to selected claims for 1–90 days. `holderName` and `fitForStudy` are mandatory.
4. The university fetches a presentation that contains only the granted claims and their salts, then submits it for verification. Seven checks produce `VALID`, `INVALID` or `INDETERMINATE`.
5. The student can revoke access at any time. Every access is recorded in the student's access history.

What makes MedSec different from ordinary document verification:
- the student controls disclosure field by field;
- the verifier never receives the full medical record;
- consent is time-limited and revocable;
- the integrity evidence is anchored outside the operator's database.

## 5. Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["frontend/ (Vite, :5173)<br/>PENDING"]
  end
  subgraph Backend["backend/ (Express, :3001)"]
    API["REST API<br/>auth · RBAC · consent"]
    CRY["crypto<br/>Ed25519 · SHA-256 · AES-256-GCM"]
    DB[("SQLite<br/>credentials · grants · audit")]
    API --- CRY
    API --- DB
  end
  subgraph Chain["blockchain/ (:4000) — PENDING"]
    SVC["Zcash anchoring service"]
    ZEC[("Zcash testnet<br/>memo: MEDSEC1:&lt;commitment&gt;")]
    SVC --> ZEC
  end
  UI -- "JSON + HttpOnly session cookie<br/>(Vite proxy /api)" --> API
  API -- "commitment only<br/>+ X-Service-Token" --> SVC
```

- **Backend:** a single Express process with one SQLite file. All authorization decisions are made here. Details: [`backend/README.md`](backend/README.md).
- **Blockchain service:** a separate local HTTP service (`GET /health`, `POST /anchors`, `GET /anchors/:txid`). It reports its `mode` (`zcash-testnet` or `simulation`) and the commitment it reads from the memo.
- **Contract:** [`docs/api.md`](docs/api.md) v0.4.1 is normative for all three parts.

## 6. Technology stack

| Layer | Technology |
|---|---|
| Backend | Node.js ≥ 22.13, TypeScript, Express 5, Zod 4, SQLite via built-in `node:sqlite` |
| Cryptography | Node.js `crypto`: Ed25519, SHA-256, AES-256-GCM, scrypt, CSPRNG |
| Tests | Vitest, Supertest |
| Blockchain | Zcash testnet via the `blockchain/` service (**PENDING**) |
| Frontend | Vite-based web UI (**PENDING**) |

## 7. Zcash integration

- **What is anchored:** the 32-byte commitment `SHA-256(canonical signed payload)`, written as the memo `MEDSEC1:<64 hex>`. The payload contains per-claim salted digests and a 32-byte random nonce, so the commitment reveals nothing and cannot be guessed.
- **Never on-chain:** names, IDs, claim values, diagnoses, organization identifiers.
- **Verification requires all of:** a real Zcash mode, ≥ 1 confirmation, the commitment read from the memo by the service equal to the hash of the presented payload and to the stored commitment, the same txid, and an unchanged mode. A txid alone, or a transaction shown in an explorer, is **not** treated as evidence: an explorer cannot show the content of a shielded memo.
- **Failure handling:** unreachable service or pending confirmation gives `UNAVAILABLE`, and simulation gives `SIMULATED`. Either way the result is `INDETERMINATE`, never `VALID`. Anchor submission has its own timeout (60 s); after an ambiguous timeout MedSec never resubmits automatically.
- **Why Zcash:** shielded transactions with encrypted memos allow the commitment to be anchored without publicly linking it to the clinic's activity, while still giving a tamper-evident, independently timestamped record. **PENDING:** the transaction type and wallet tooling are chosen and verified by `feature/zcash`.

### What each mechanism guarantees

| Mechanism | Guarantees | Does **not** guarantee |
|---|---|---|
| **Ed25519 signature** (trusted issuer key registry) | The credential was signed by the holder of a trusted issuer key and the signed payload has not been modified | That the medical information is factually correct |
| **Zcash commitment** (once confirmed) | The committed data existed by the time of block inclusion; a later altered version would not match | Medical accuracy, legal validity, or current authorization. It does **not** prevent an issuer from creating a new credential (which gets a new commitment and time) |
| **Backend authorization** | Current access permissions, credential status and role restrictions are enforced on every request | Anything if the backend is compromised or unavailable: these guarantees depend on its integrity and availability |
| **Salted claim hashes** (selective disclosure) | Selected fields can be disclosed and verified without revealing the other claim values | Hiding of disclosed values. This is **not** a zero-knowledge proof and **not** a standards-compliant SD-JWT implementation |
| **AES-256-GCM** | Private clinical data is unreadable at rest and tampering is detected | Protection against a compromised server, which holds the key |

## 8. Privacy and security model

| Data | Who can see it |
|---|---|
| Diagnoses, clinical notes, physician (private data) | Issuing clinic and the student only. Encrypted at rest. **Never** sent to universities or to the blockchain service |
| Public claims (`holderName`, `dateOfBirth`, `fitForStudy`, `vaccinationsUpToDate`, `physicalActivityGroup`) | Clinic and student. A university sees **only granted claims** |
| Commitment | Blockchain service, Zcash |
| Access history | Student: all events about their data. University: its own actions. Clinic: its own staff's actions only, so it does not learn where the student applied |
| Verification history | University; check results only, no claim values |

Security controls:
- scrypt password hashing;
- server-side sessions (`HttpOnly`, `SameSite=Strict`, only the token hash is stored, 8 h absolute / 60 min idle);
- CSRF protection: exact `Origin` allow-list plus JSON-only bodies;
- role-based and object-level authorization (foreign objects return `404`);
- strict input validation;
- safe error responses;
- `Cache-Control: no-store`;
- an enum-only audit log.

An adversarial review was performed. Its findings, including a race between revocation and an in-flight verification, were fixed and have regression tests. Details: [`backend/README.md`](backend/README.md) §4.

**Revocation.** Access revocation prevents future authorized retrieval and online verification according to backend policy. It **cannot erase** information a university has already received; an old presentation still passes an offline signature check.

## 9. Trust assumptions

- **Backend operator:** trusted. It holds the AES key and issuer private keys (on disk, no KMS/HSM, no rotation), runs the issuer key registry, and stores consent and revocation state. Revocation is centralized.
- **Blockchain service operator:** trusted to report its `mode` and the memo contents truthfully. The backend validates response shapes, but cannot cryptographically prove that the service talks to Zcash. Anyone holding the transaction and, for shielded memos, the viewing key can re-check independently.
- **Issuer trust registry:** local to the backend. There is no external accreditation list.

## 10. Installation and configuration

Requirements: Node.js ≥ 22.13 (tested on Node 26), npm, openssl.

```bash
git clone https://github.com/TOOleksandr-0101/MedSec.git
cd MedSec/backend
npm ci
cp .env.example .env
```

Set in `backend/.env` (never commit it):

| Variable | Value |
|---|---|
| `DATA_ENCRYPTION_KEY` | `openssl rand -base64 32` (required) |
| `SEED_DEMO_PASSWORD` | local demo password, ≥ 12 characters (required for seeding) |
| `BLOCKCHAIN_SERVICE_TOKEN` | `openssl rand -hex 32`; same value in the blockchain service |
| `BLOCKCHAIN_SERVICE_URL` | default `http://localhost:4000` |
| `ALLOWED_ORIGINS` | default `http://localhost:5173` |

The full list is in `backend/.env.example`. An invalid configuration stops startup with a readable message that never prints secret values.

## 11. Running the three services

```bash
# 1. Blockchain service on :4000, choose one
#    real Zcash testnet: start the blockchain/ service (PENDING; see blockchain/ once merged)
cd backend && npm run blockchain:sim        # ⚠️ development simulator, NOT Zcash

# 2. Backend on :3001
cd backend && npm run db:init && npm run dev

# 3. Frontend on :5173 (PENDING; see frontend/ once merged)
```

Demo accounts (synthetic; password = `SEED_DEMO_PASSWORD`): `clinic@medsec.demo`, `student@medsec.demo`, `student2@medsec.demo`, `university@medsec.demo`, `university2@medsec.demo`.

## 12. Testing

```bash
cd backend
npm run typecheck
npm test              # 109 pass, 1 skipped (real Zcash e2e, PENDING)
npm run test:zcash    # real testnet acceptance test, needs the feature/zcash service (see backend/QA.md)
```

The suite covers valid, tampered (value, signature, salt, untrusted key), expired and revoked credentials; unauthorized universities; revoked and expired access; incorrect commitment and txid; missing, pending, simulated, malformed and unauthenticated blockchain responses; duplicate anchoring; concurrent revocation; and private-data exposure (API responses, logs, and blockchain traffic). Test taxonomy and QA procedures: [`backend/QA.md`](backend/QA.md).

## 13. Demonstration

```bash
cd backend && npm run demo     # needs a running backend and blockchain service
```

| # | Step | Expected (real Zcash) | With simulator |
|---|---|---|---|
| 1 | Clinic issues a signed credential | `201`, Ed25519 signature, commitment | same |
| 2 | Commitment registered | testnet txid, `confirmed` after ≥ 1 block | `mode: simulation` |
| 3 | Student grants `holderName` + `fitForStudy` for 7 days | grant `active` | same |
| 4 | University verifies | **`VALID`**, 7 × PASS | `INDETERMINATE` (`SIMULATED`) |
| 5 | Private data hidden | no diagnoses in the presentation; private endpoint `403` | same |
| 6 | Modified claim | `INVALID` (`DISCLOSURE_INTEGRITY: FAIL`); unauthorized university → `404` / `INVALID` | same |
| 7 | Student revokes; university re-verifies | `403`; `INVALID` (`ACCESS_GRANT: FAIL`) | same |

The full walkthrough, curl commands and recovery steps are in [`backend/DEMO.md`](backend/DEMO.md). If testnet confirmations are slow, `DEMO_CREDENTIAL_ID` runs steps 3–7 on a credential anchored earlier and states explicitly that its transaction was not broadcast during that run.

## 14. Known limitations

- **PENDING:** frontend and real Zcash integration. Without the Zcash service, no verification can be `VALID`.
- Not zero-knowledge and not SD-JWT: disclosed claims are revealed in full.
- Already-disclosed data cannot be remotely erased; revocation is centralized and off-chain.
- Public claim values are stored in plaintext in the database; only private clinical data is encrypted.
- A single AES key and issuer keys are stored on disk; there is no key rotation.
- The backend and the blockchain service are trusted parties.
- The rate limiter and anchoring lock are in-memory (single process only).
- **Metadata and correlation:** the stable pseudonymous student ID in the signed payload lets colluding universities link presentations. Anchoring times and transaction patterns may reveal issuance activity.

## 15. AI assistance, attribution and dependencies

- **Built during the Build Weekend**, starting 2026-12-19. No pre-existing project code.
- **AI assistance:** significant parts of the backend code, tests and documentation were written with an AI coding assistant (Claude, Anthropic) under the team's direction, then reviewed and tested by the team. An AI-assisted adversarial security review was also performed (see pull request #1).
- **Dependencies:**
  - runtime: express, helmet, cors, cookie-parser, zod (MIT);
  - development: tsx, vitest, supertest, @types/* (MIT); typescript (Apache-2.0);
  - Node.js built-ins.
- **Data:** synthetic only. Organization and person names are fictional.

## License

Not yet chosen for the repository (team decision pending). `backend/package.json` currently declares MIT.

# MedSec

**Privacy-preserving medical credential exchange, anchored on Zcash.**

Zcash Build Weekend Kazakhstan 2026 · Category III: Records & Verification

> ⚠️ Hackathon prototype. All patient data is **synthetic**. MedSec is not production-ready and makes no claim of regulatory compliance.

## Implementation status

| Component | Directory / branch | Status |
|---|---|---|
| Backend: REST API, database, auth, credentials, consent, verification | `backend/` · `feature/api` | ✅ **Implemented and tested** (104 automated tests) |
| Shared API contract | `docs/api.md` · `feature/api` | ✅ v0.4 |
| Blockchain service client in the backend | `backend/` | ✅ Implemented, tested against a simulator and failure modes |
| **Real Zcash integration** (testnet transactions with the commitment memo) | `blockchain/` · `feature/zcash` | ⏳ **Pending** — not yet implemented or verified |
| **Frontend** (web UI) | `frontend/` · `feature/ui` | ⏳ **Pending** — not yet implemented |
| Blockchain **simulator** (development only) | `backend/scripts/` | ⚠️ Simulation. Never reported as Zcash; verification shows `SIMULATED` → `INDETERMINATE` |

Until the Zcash service is merged and verified, MedSec **cannot** produce a `VALID` verification. This is intentional: an unavailable or simulated blockchain check is never treated as success.

---

## 1. Problem and idea

A university admission process asks for a medical certificate (similar to form 086/u). Today the student hands over the whole document, including diagnoses, physician notes and date of birth. The university only needs to know **who** the certificate belongs to and whether the student is **fit for study**.

- A **clinic** issues a digitally signed credential. Each public claim is hidden behind a salted hash; private clinical data is encrypted.
- A **commitment** (SHA-256) of the signed credential is registered on **Zcash**. No medical data, names or identifiers go on-chain.
- The **student** decides which university may see which claims, for how many days, and can revoke access at any time.
- The **university** verifies the issuer signature, claim integrity, expiration, revocation, consent and the Zcash commitment, and never receives private clinical notes.

## 2. Architecture

```
┌────────────┐  JSON + session cookie  ┌──────────────────────────┐  JSON + service token  ┌─────────────────────┐
│ frontend/  │ ──────────────────────▶ │ backend/                 │ ─────────────────────▶ │ blockchain/         │
│ web UI     │      docs/api.md §4     │ Express · SQLite · Zod   │    docs/api.md §5      │ Zcash anchoring     │
│ (pending)  │                         │ crypto · consent · audit │   (commitment only)    │ service (pending)   │
└────────────┘                         └──────────────────────────┘                        └─────────────────────┘
```

- **Backend:** a single Express process with one SQLite file. All authorization decisions are made here. See [`backend/README.md`](backend/README.md) for the module layout, DB schema and security design.
- **Blockchain service:** a separate local HTTP service with three endpoints (`GET /health`, `POST /anchors`, `GET /anchors/:txid`). It writes and reads the memo `MEDSEC1:<64-hex commitment>` and reports its `mode` (`zcash-testnet` or `simulation`).
- **Frontend:** consumes the public API through a Vite proxy (`/api → localhost:3001`).
- **Contract:** [`docs/api.md`](docs/api.md) (v0.4) is normative for all three parts.

### What each mechanism proves

| Mechanism | Proves | Does **not** prove |
|---|---|---|
| Ed25519 signature (clinic key, server-side trusted registry) | The credential was issued by that clinic and not modified | That the medical content is true |
| Salted SHA-256 claim digests | A disclosed value is exactly what the clinic signed; undisclosed claims stay hidden | Anything about undisclosed claims. **Not a zero-knowledge proof.** |
| Zcash commitment | The credential existed unchanged no later than the block time | Truth, authorship or legal validity. Revocation is not on-chain |
| AES-256-GCM | Private clinical data is unreadable at rest and tamper-evident | Protection against a compromised server (it holds the key) |

## 3. Privacy model

| Data | Who can see it |
|---|---|
| Diagnoses, clinical notes, physician (private data) | Issuing clinic and the student only. Encrypted at rest. **Never** sent to universities or the blockchain service |
| Public claims (`holderName`, `dateOfBirth`, `fitForStudy`, `vaccinationsUpToDate`, `physicalActivityGroup`) | Clinic and student. A university sees **only the claims the student granted**; `holderName` and `fitForStudy` are mandatory |
| Credential commitment (32-byte hash) | Blockchain service and Zcash. Reveals nothing (salted, includes a 32-byte random nonce) |
| Access history (audit log) | Student: everything about their own data. University: its own actions. Clinic: its own staff's actions, but **not** where the student applied |
| Verification history | University; stores check results only, never claim values |

- **Consent** is checked against the database on every request and revocation takes effect immediately, including for a verification already in progress.
- **Data already disclosed cannot be remotely erased.** Revocation blocks future access and future MedSec verification only.
- **Trust assumptions.** The MedSec backend operator is trusted. It holds the AES key and issuer keys, runs the issuer key registry, and stores consent and revocation state. The blockchain service is trusted to report its mode and memo contents truthfully.
- **Data collected:** synthetic demo accounts (email, display name, scrypt password hash), credentials, grants, verification results, and an enum-only audit log. No real personal or medical data.

## 4. Setup

Requirements: **Node.js ≥ 22.13** (uses the built-in `node:sqlite`), npm, `openssl`. Tested on Node 26.

```bash
git clone https://github.com/TOOleksandr-0101/MedSec.git
cd MedSec/backend
npm install
cp .env.example .env
```

Edit `backend/.env`:

```bash
DATA_ENCRYPTION_KEY=<openssl rand -base64 32>
BLOCKCHAIN_SERVICE_TOKEN=<openssl rand -hex 32>      # same value in the blockchain service
SEED_DEMO_PASSWORD=<local demo password, min 12 chars>
```

Run:

```bash
npm run db:init           # reset DB, seed synthetic demo accounts, create the clinic's Ed25519 key
npm run dev               # API on http://localhost:3001/api
```

Blockchain service, choose one:

```bash
# real Zcash testnet: start the blockchain/ service (pending, see blockchain/ once merged)
npm run blockchain:sim    # ⚠️ development simulator on :4000, mode "simulation", NOT Zcash
```

Demo accounts (synthetic; password = `SEED_DEMO_PASSWORD`): `clinic@medsec.demo`, `student@medsec.demo`, `student2@medsec.demo`, `university@medsec.demo`, `university2@medsec.demo`.

## 5. Testing

```bash
cd backend
npm run typecheck
npm test                  # 104 tests: crypto, auth/CSRF/sessions, credentials, anchoring,
                          # verification, blockchain client, review regressions, full demo flow
```

The suite covers valid, tampered, expired and revoked credentials; an unauthorized university; revoked and expired access; an incorrect blockchain commitment; a missing blockchain connection; simulated anchors; and private-data exposure prevention. Tests use an in-memory database and an in-memory **test double** of the blockchain service.

## 6. Demo workflow

With the backend (and a blockchain service) running:

```bash
cd backend && npm run demo
```

| # | Step | Expected |
|---|---|---|
| 1 | Clinic issues a signed credential | `201`, Ed25519 signature, commitment |
| 2 | Commitment registered via the blockchain service | txid; `confirmed` after ≥ 1 confirmation |
| 3 | Student grants a university access to `holderName` + `fitForStudy` for 7 days | grant `active` |
| 4 | University verifies | **`VALID`** with real Zcash · `INDETERMINATE` with the simulator |
| 5 | Private data stays hidden | presentation has no diagnoses or hidden claims; private endpoint → `403` |
| 6 | Altered credential (`fitForStudy` changed) | `INVALID` — `DISCLOSURE_INTEGRITY: FAIL` |
| 7 | Student revokes access | presentation `403`; verification `INVALID` — `ACCESS_GRANT: FAIL` |

Full commands, curl walkthrough and expected outputs: [`backend/DEMO.md`](backend/DEMO.md).

## 7. Team responsibilities

| Area | Branch | Scope |
|---|---|---|
| Frontend | `feature/ui` | `frontend/`: clinic, student and university screens |
| Backend & API contract | `feature/api` | `backend/`, `docs/api.md` |
| Zcash integration | `feature/zcash` | `blockchain/`: anchoring service per `docs/api.md` §5 |

Workflow: each developer works only in their branch and directory; nobody pushes to `main` directly; interface changes go through `docs/api.md` first.

## 8. Known limitations

- **Pending:** frontend and real Zcash integration (see status table). Without the Zcash service, no verification can be `VALID`.
- **Not zero-knowledge.** Disclosed claims are revealed in full; selective disclosure uses salted hashes.
- **No remote erasure** of data a university has already received. An old presentation still passes an *offline* signature check; only online verification reflects revocation.
- **Revocation is off-chain** (backend database only).
- Public claims are stored in plaintext in the database; only private clinical data is encrypted.
- Single AES key and issuer keys stored on disk (no KMS/HSM, no key rotation).
- The backend operator and the blockchain service operator are trusted parties; the issuer trust registry is local.
- In-memory rate limiter and anchoring lock (single process only).
- A stable pseudonymous student ID in the signed payload lets colluding universities link presentations.

More detail: [`backend/README.md`](backend/README.md) §5 and [`docs/api.md`](docs/api.md) §6.

## 9. Attribution and disclosure

- **Built during the Build Weekend.** No pre-existing project code. The repository was created on 2026-12-19.
- **AI assistance.** Significant parts of the backend code, tests and documentation were written with an AI coding assistant (Claude, Anthropic) under the team's direction, then reviewed and tested by the team. An AI-assisted adversarial security review was also performed; its findings and fixes are listed in pull request #1.
- **Third-party components:**
  - express, helmet, cors, cookie-parser, zod: runtime, MIT
  - tsx, vitest, supertest, @types/*: development, MIT
  - typescript: development, Apache-2.0
  - Node.js built-ins (`crypto`, `node:sqlite`)
- **Synthetic data only.** No real patients, clinics or universities. Names such as "Synthetic City Clinic No. 1" and "Demo Technical University" are fictional.

## License

Not yet chosen for the repository (team decision pending). `backend/package.json` currently declares MIT.

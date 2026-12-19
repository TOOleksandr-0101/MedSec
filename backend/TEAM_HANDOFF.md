# Team Handoff — Backend (`feature/api`)

Backend status: **implemented and tested** (109 passing tests + 1 real-Zcash test pending). QA guide: [`QA.md`](QA.md) · readiness: [`INTEGRATION_READINESS.md`](INTEGRATION_READINESS.md). PR: https://github.com/TOOleksandr-0101/MedSec/pull/1 (not merged).

## 1. Startup

```bash
cd backend
npm install
cp .env.example .env            # then fill in the three secrets (§4)
npm run db:init                 # reset DB + seed demo accounts + clinic Ed25519 key
npm run dev                     # http://localhost:3001/api
npm test                        # 109 pass, 1 skipped (real Zcash e2e, pending)
```

Optional:

```bash
npm run blockchain:sim          # ⚠️ simulator on :4000 (mode "simulation", NOT Zcash)
npm run demo                    # 7 demo steps against the running backend
```

Health check: `curl -s localhost:3001/api/health` → `{"data":{"status":"ok","blockchain":{"reachable":…,"mode":…}}}`

## 2. API contract

- **Location:** [`docs/api.md`](../docs/api.md) · **version v0.4** (2026-12-19)
- §4 is the public API (frontend), §5 the blockchain service API (Zcash), §2.8 the verification result model.
- Any change to request/response shapes goes through `docs/api.md` first, agreed in the team chat.

## 3. Demo accounts

Created by `npm run db:init`; all use the password from `SEED_DEMO_PASSWORD` in `backend/.env`.

| Email | Role | Organization |
|---|---|---|
| `clinic@medsec.demo` | clinic | Synthetic City Clinic No. 1 |
| `student@medsec.demo` | student | — |
| `student2@medsec.demo` | student | — |
| `university@medsec.demo` | university | Demo Technical University |
| `university2@medsec.demo` | university | Other Demo University (the "unauthorized university") |

Re-running `npm run db:init` wipes all credentials and grants, but keeps the clinic key.

## 4. Environment (`backend/.env`, never commit)

| Variable | Value |
|---|---|
| `DATA_ENCRYPTION_KEY` | **required** — `openssl rand -base64 32` |
| `SEED_DEMO_PASSWORD` | **required for seeding** — ≥ 12 chars, local only |
| `BLOCKCHAIN_SERVICE_TOKEN` | `openssl rand -hex 32`. Must match the blockchain service |
| `BLOCKCHAIN_SERVICE_URL` | default `http://localhost:4000`. Empty → all blockchain checks `UNAVAILABLE` |
| `ALLOWED_ORIGINS` | default `http://localhost:5173` (comma-separated). Used for CORS and the CSRF Origin check |
| `BLOCKCHAIN_ANCHOR_TIMEOUT_MS` | default `60000`. Timeout for `POST /anchors` (tx construction + broadcast). On timeout the outcome is ambiguous; MedSec never retries automatically |
| `PORT` · `DATABASE_PATH` · `ISSUER_KEYS_DIR` · `BLOCKCHAIN_TIMEOUT_MS` | defaults `3001` · `data/medsec.sqlite` · `keys` · `5000` (status reads) |

## 5. Frontend integration (`feature/ui`)

1. Vite proxy, so cookies are same-origin:
   ```ts
   // frontend/vite.config.ts
   export default defineConfig({ server: { proxy: { "/api": "http://localhost:3001" } } });
   ```
2. Every request uses `fetch("/api/...", { credentials: "include" })`. Every POST sends `Content-Type: application/json` and a JSON body (`{}` if empty). The browser adds `Origin` automatically.
3. Responses: success is `{ data }`; failure is `{ error: { code, message, requestId, details? } }`. Show `error.message`; `details` lists validation problems per field.
4. Screens and their endpoints:
   - **Login:** `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`
   - **Clinic:** `POST /api/credentials`, `GET /api/credentials`, `POST /api/credentials/:id/anchor`, `GET /api/credentials/:id/anchor` (poll every ~5 s while `submitted`), `POST /api/credentials/:id/revoke`
   - **Student:** `GET /api/credentials`, `GET /api/credentials/:id/private`, `GET /api/organizations?type=university`, `POST /api/grants`, `GET /api/grants`, `POST /api/grants/:id/revoke`, `GET /api/audit-logs`
   - **University:** `GET /api/grants?status=active`, `GET /api/grants/:id/presentation`, `POST /api/verifications` with body `{ "presentation": … }`, `GET /api/verifications`
5. **Rendering rules (required):**
   - `VALID` green. `INVALID` red. `INDETERMINATE` amber, never green.
   - Show all 7 `checks[]` with their `status` and `detail`.
   - `blockchain.mode === "simulation"` → show the label "SIMULATED — not on Zcash" and no explorer link.
   - Grants require `holderName` and `fitForStudy` (pre-checked, not removable); `durationDays` is 1–90.
6. **Tamper demo:** on the university screen, a "Modify a claim" button edits a value in the fetched presentation JSON and re-submits it to `POST /api/verifications`. The expected result is `INVALID`.
7. Audit scope changed in v0.4: the **clinic** sees only its own staff's actions (no grants or verifications).

## 6. Zcash integration requirements (`feature/zcash`)

Implement a local HTTP service (any language) on port **4000**, exactly as in `docs/api.md` §5:

| Endpoint | Behavior |
|---|---|
| `GET /health` | `{ "status":"ok", "mode":"zcash-testnet", "network":"testnet", "synced":true, "blockHeight":N }` |
| `POST /anchors` `{ "commitment":"<64 lowercase hex>" }` | Broadcast a Zcash testnet tx whose memo is exactly `MEDSEC1:<commitment>`. Reply `202 { txid, status:"submitted", mode, network, explorerUrl }` |
| `GET /anchors/:txid` | `{ txid, status:"pending"\|"confirmed"\|"not_found", commitment:<parsed from memo or null>, confirmations, blockHeight, blockTime, mode, network, explorerUrl }` |

Requirements:

- Check the header `X-Service-Token` against `BLOCKCHAIN_SERVICE_TOKEN`.
- Return the **same `txid`** that was requested.
- **Recommended (proposed, needs your agreement):** make `POST /anchors` idempotent per commitment — if the same commitment was already broadcast, return the original `txid` with `202` instead of sending a new transaction. This makes a clinic retry after an ambiguous timeout safe (see §8).
- The backend waits up to `BLOCKCHAIN_ANCHOR_TIMEOUT_MS` (default 60 s) for `POST /anchors` and `BLOCKCHAIN_TIMEOUT_MS` (5 s) for reads. Return from `POST /anchors` right after broadcast; do not wait for confirmation.
- Return `"pending"` (not `"not_found"`) while the tx is in the mempool.
- Errors: `400 INVALID_COMMITMENT`; `503 WALLET_UNAVAILABLE` / `INSUFFICIENT_FUNDS` / `NODE_UNAVAILABLE`.
- The service receives **only** the commitment. Never log or store anything else, and never commit seed phrases, spending keys or wallet files (`.gitignore` already covers `**/wallet/`, `wallet.dat` and `*seed*.txt`).
- Report `mode: "simulation"` if anything is faked. The backend will then show `SIMULATED` and never `VALID`.
- **Acceptance test:**
  1. Run the backend against the service.
  2. Run `npm run demo`.
  3. Step 4 must print `PASS BLOCKCHAIN_ANCHOR … Commitment found in Zcash testnet transaction` and `result: VALID`.
  4. Optionally look up the txid in a testnet explorer. **Note:** an explorer only shows that a transaction exists and was mined; it does **not** reveal or prove the content of a shielded memo. The commitment match is proven by the service reading the memo (with its viewing key) and by the backend comparing it to its own commitment.
- Automated acceptance: `ZCASH_E2E=1 ZCASH_SERVICE_URL=http://localhost:4000 ZCASH_SERVICE_TOKEN=<token> npm run test:zcash` (broadcasts one testnet tx, waits for confirmation, requires `VALID`).

## 7. Remaining tasks

| Owner | Task | Priority |
|---|---|---|
| feature/zcash | Implement §6 on testnet; fund the testnet wallet; pass the acceptance test | **Critical**: required for any `VALID` and for "Use of Zcash" (25%) |
| feature/ui | Done (PR #2, verified with the simulator). Fix the review items M1, M2, L1 in [`INTEGRATION_READINESS.md`](INTEGRATION_READINESS.md) §6 | High |
| feature/zcash | Answer the coordination request in [`INTEGRATION_READINESS.md`](INTEGRATION_READINESS.md) §8 (idempotent `POST /anchors`, latency); open a PR into `main` | **Critical** |
| Team | Update the root README status table once frontend and Zcash are verified; add team member names; choose a license | High |
| Team | End-to-end rehearsal: frontend + backend + real Zcash; record the ≤ 3 min video ([`DEMO.md`](DEMO.md) §4) | High |
| Team | Confirm the Zcash transaction type (shielded memo?) and update the Zcash answer in [`DEFENSE.md`](DEFENSE.md) | Medium |
| Team | Submission: public repo, full 40-char commit hash (`git rev-parse HEAD`), video link in the Telegram topic | Before 2026-12-20 23:59 (Astana) |
| feature/api | Review and merge PR #1 after a teammate's approval; support integration questions | Ongoing |

## 8. Anchoring states and ambiguous timeouts

| Stage | Where it is visible |
|---|---|
| Construction + broadcast | inside `POST /api/credentials/:id/anchor` (blocks up to `BLOCKCHAIN_ANCHOR_TIMEOUT_MS`) |
| Accepted by the service | `202`, `blockchain.status = "submitted"`, txid known |
| Pending confirmation | `GET …/anchor` keeps `submitted`; verification shows `BLOCKCHAIN_ANCHOR: UNAVAILABLE` → `INDETERMINATE` |
| Confirmed | `status = "confirmed"` (≥ 1 confirmation **and** commitment read from the memo matches) |
| Commitment verified | during every verification: on-chain commitment = SHA-256(presented payload) = stored commitment, mode unchanged, same txid |

If `POST …/anchor` returns `503` with *"may still have been broadcast"*, **do not click retry immediately**. First check the blockchain service or wallet for a transaction carrying `MEDSEC1:<commitment>`. The backend recorded nothing, so a retry sends a new transaction unless the service is idempotent per commitment (see §6).


# MedSec — QA Guide

Reusable procedures for validating the backend alone and integrated with the frontend and the Zcash service.
Status labels: **PASS** · **FAIL** · **BLOCKED** · **NOT RUN** · **SIMULATED** · **PENDING**.

Related docs: [`DEMO.md`](DEMO.md) (walkthrough), [`TEAM_HANDOFF.md`](TEAM_HANDOFF.md) (integration rules), [`INTEGRATION_READINESS.md`](INTEGRATION_READINESS.md) (latest results), [`../docs/api.md`](../docs/api.md) (contract).

---

## 1. Test layers

| Layer | Files | Dependencies | Command | Status |
|---|---|---|---|---|
| Unit | `test/crypto.test.ts` | none | `npm test` | PASS |
| Backend integration (HTTP via Supertest, in-memory DB, in-memory blockchain **test double**) | `auth`, `credentials`, `anchoring`, `verification`, `review-regressions`, `demo-flow` `.test.ts` | none | `npm test` | PASS |
| Blockchain client + simulator end to end (real HTTP) | `test/blockchain-client.test.ts` | spawns the simulator and raw HTTP servers in-process | `npm test` | PASS, reaching **SIMULATED** end to end |
| Live simulator demo (running processes) | `scripts/demo.ts` | backend + `npm run blockchain:sim` | `npm run demo` | SIMULATED |
| **Real Zcash** end to end | `test/e2e/zcash-real.test.ts` | `feature/zcash` service on testnet | `npm run test:zcash` | **PENDING** (skipped by `npm test`) |
| **Browser** end to end | `frontend/test/e2e/*.spec.ts` (Playwright) + manual checklist (§5) | `feature/ui` + backend + simulator, Google Chrome | `npx playwright test` in `frontend/` | **SIMULATED** (main workflow PASS; mobile scenario FAIL: test-helper defect, fix requested) |

The backend adds no browser automation dependency; Playwright lives in `frontend/`.

## 2. Baseline validation

```bash
cd backend
npm ci
npm run typecheck        # expect exit 0, no "error TS"
npm test                 # expect: 109 passed, 1 skipped (real Zcash), 0 failed
npm audit                # expect: found 0 vulnerabilities
```

Clean install in isolation (does not touch your dev DB or `.env`):

```bash
QA=$(mktemp -d) && cd "$QA" && git clone --branch feature/api https://github.com/TOOleksandr-0101/MedSec.git
cd MedSec/backend && npm ci && cp .env.example .env
# edit .env: PORT=3101, DATA_ENCRYPTION_KEY, SEED_DEMO_PASSWORD, BLOCKCHAIN_SERVICE_URL=http://localhost:4101
npm run db:init && npm test
SIMULATOR_PORT=4101 npm run blockchain:sim &   # separate ports from your dev setup
npm run dev &
curl -s localhost:3101/api/health
```

Expected configuration errors (exit code 1, readable message, no secret values):

| Case | Expected message |
|---|---|
| no `DATA_ENCRYPTION_KEY` | `DATA_ENCRYPTION_KEY: Invalid input: expected string, received undefined` |
| key not 32 bytes | `DATA_ENCRYPTION_KEY: must be exactly 32 bytes, base64-encoded …` |
| bad `BLOCKCHAIN_SERVICE_URL` | `BLOCKCHAIN_SERVICE_URL: Invalid URL` |
| `db:init` without `SEED_DEMO_PASSWORD` | `SEED_DEMO_PASSWORD is not set (min 12 chars)…` |

Persistence check: issue a credential, restart the backend, then `GET /api/credentials/:id/private` must return `integrity: "PASS"` (same AES key, same DB). After a second `npm run db:init`, the issuer key file must be byte-identical.

Environment variables override `backend/.env`, so `DATABASE_PATH=/tmp/x.sqlite PORT=3102 npm run dev` gives a fully isolated instance.

## 3. Scenario coverage matrix

| Scenario | Covered by | Expected |
|---|---|---|
| Valid credential, all 7 checks | `verification` › valid credential; `demo-flow` | `VALID` (with the test double in real mode) |
| Modified disclosed claim | `verification` › tampered; `demo-flow` step 6 | `DISCLOSURE_INTEGRITY: FAIL` → `INVALID` |
| Modified signature | `verification` › modified signature (1 char); `review-regressions` › encoding | `ISSUER_SIGNATURE: FAIL` |
| Untrusted issuer key | `verification` › forged key outside the registry; revoked registry key | `ISSUER_SIGNATURE: FAIL` |
| Missing mandatory disclosure / extra / duplicate | `verification` › incomplete; extra or duplicated | `DISCLOSURE_POLICY: FAIL` |
| Incorrect disclosure salt | `verification` › incorrect disclosure salt | `DISCLOSURE_INTEGRITY: FAIL` |
| Incorrect commitment | `verification` › incorrect on-chain commitment; altered payload | `BLOCKCHAIN_ANCHOR: FAIL` |
| Incorrect transaction ID | `verification` › injected txid ignored; `review-regressions` › answer for another txid | `FAIL` |
| Expired credential | `verification` › expired (2 variants) | `EXPIRATION` / `ACCESS_GRANT: FAIL` |
| Revoked credential | `verification` › revoked; `review-regressions` › revoked during verification | `REVOCATION: FAIL` |
| Expired access grant | `verification` › expired access | presentation `403`; `INVALID` |
| Revoked access grant | `verification` › revoked access; `demo-flow` step 7 | presentation `403`; `INVALID` |
| Unauthorized university | `verification` › unauthorized university | `404`; `INVALID`, other checks `SKIPPED` |
| Missing blockchain connection | `verification`; `blockchain-client` › refused / not configured | `UNAVAILABLE` → `INDETERMINATE` |
| Pending confirmation | `verification` › unconfirmed anchor | `UNAVAILABLE` → `INDETERMINATE` |
| Simulated blockchain response | `verification` › simulated; `blockchain-client` › full stack with simulator | `SIMULATED` → `INDETERMINATE` |
| Mode switch after anchoring | `verification` › mode switch | `FAIL` |
| Malformed blockchain response | `blockchain-client` › contract violation | service error, never `PASS` |
| Blockchain authentication failure | `blockchain-client` › wrong token | service error → `502` on anchor |
| Blockchain timeout (read) | `blockchain-client` › hanging service | `UNAVAILABLE` |
| Blockchain timeout (anchor submit, ambiguous) | `blockchain-client` › timed-out anchor | `503` "may still have been broadcast", nothing recorded |
| Duplicate registration requests | `anchoring` › double anchoring; `review-regressions` › concurrent | `409`, one transaction |
| Concurrent access revocation | `review-regressions` › revoked during in-flight verification | `INVALID` |
| Private data exposure | `credentials`, `verification`, `demo-flow`, `blockchain-client` › privacy (HTTP traffic + logs) | no notes/diagnoses/hidden claims |
| CSRF / Origin / sessions | `auth` | `403 ORIGIN_NOT_ALLOWED`, `415`, idle/absolute expiry |

## 4. Privacy validation checklist

| Where private clinical data must be absent | How it is checked | Status |
|---|---|---|
| University API responses and presentations | `verification`, `demo-flow` (marker strings) | PASS |
| Unauthorized student responses | `credentials` › other student `404` | PASS |
| Application logs | `blockchain-client` › privacy (captures `console.*` during the full flow + error path) | PASS |
| Error messages | `auth` › safe errors; Zod errors contain field paths, not values | PASS |
| Blockchain service requests | `blockchain-client` › privacy (capturing proxy: POST body is exactly `{commitment}`) | PASS |
| Zcash memo content | must be exactly `MEDSEC1:<commitment>`; read back in `test:zcash` | **PENDING** |
| Browser-visible responses | §5 browser checklist (DevTools → Network) | **PENDING** |

## 5. Browser checklist (executed in Phase B1 with the simulator; repeat with real Zcash)

Automated equivalents: `frontend/test/e2e/workflow.spec.ts` (Playwright, needs Google Chrome and `MEDSEC_TEST_PASSWORD`) and the network capture described in `INTEGRATION_READINESS.md` §5. On Node ≥ 25, run frontend Vitest with `NODE_OPTIONS=--no-experimental-webstorage`.

Start all three services (frontend `:5173`, backend `:3001`, blockchain `:4000`), then in a browser with DevTools open:

1. Log in as the clinic. The `medsec_session` cookie is `HttpOnly`, `SameSite=Strict`, `Path=/api`, and `document.cookie` does not show it.
2. Issue a credential. The response has no private data. Anchor it; the UI shows `submitted`, then `confirmed`, and a `simulation` mode is visibly labeled.
3. Log in as the student, grant `holderName` + `fitForStudy`. The mandatory claims cannot be unchecked.
4. Log in as the university, open the grant, verify → `VALID` (real Zcash) or amber `INDETERMINATE` (simulator). All 7 checks are listed.
5. Network tab: no response visible to the university contains diagnoses, notes, the physician, or undisclosed claims.
6. Modify a claim → red `INVALID`.
7. Log in as `university2`: the grant is invisible (`404`).
8. The student revokes; the university's re-verification gives `INVALID`, presentation `403`.
9. Log out, then press Back: the API returns `401` and the UI returns to login.

## 6. Real Zcash procedure (executed by the team on 2026-12-20; see `blockchain/TESTNET_EVIDENCE.md`. Requires wallet-owner authorization)

1. The blockchain developer starts the service on testnet with a funded testnet wallet, using the same `BLOCKCHAIN_SERVICE_TOKEN`.
2. `curl -s -H "X-Service-Token: $TOKEN" localhost:4000/health` must report `mode: "zcash-testnet"`.
3. Run the automated acceptance test (broadcasts **one** testnet transaction):
   ```bash
   ZCASH_E2E=1 ZCASH_SERVICE_URL=http://localhost:4000 ZCASH_SERVICE_TOKEN=<token> npm run test:zcash
   ```
   It prints the txid, the **measured** submit latency, and the time to confirmation. Pass criteria:
   - `confirmed`;
   - service read-back: same txid, same commitment, `zcash-testnet`;
   - `VALID` with `BLOCKCHAIN_ANCHOR: PASS`;
   - tamper → `INVALID`, revoke → `INVALID`.
4. Live demo: `npm run demo`; record the latency lines.
5. Record the actual numbers in `INTEGRATION_READINESS.md`. **Never estimate or invent them.**
6. If submit latency approaches `BLOCKCHAIN_ANCHOR_TIMEOUT_MS` (60 s), raise it in `.env`. Do not lower the read timeout below the service's typical `GET /anchors/:txid` latency.

An explorer lookup only shows that the transaction exists. It cannot show a shielded memo, so it is not evidence of the commitment.

## 7. Integration acceptance checklist

Status as of Phase D1 (2026-12-20; combined `2f2949a` + `91d71aa` + `c7ac43c`). Tested SHAs, evidence classes (VERIFIED / DOCUMENTED BY TEAM) and limitations are in [`INTEGRATION_READINESS.md`](INTEGRATION_READINESS.md) §7.

| # | Criterion | Status now |
|---|---|---|
| 1 | Backend tests, typecheck and audit clean on the PR head | VERIFIED PASS (Node 22.13 exactly: NOT RUN) |
| 2 | Clean install from a fresh clone; health `200` | VERIFIED PASS |
| 3 | Frontend uses the Vite proxy; login cookie works in the browser | VERIFIED PASS |
| 4 | All three role flows work in the UI | VERIFIED PASS (simulator); DOCUMENTED BY TEAM (testnet, Chrome) |
| 5 | UI renders `VALID` / `INVALID` / `INDETERMINATE` and the `SIMULATED` label per handoff rules | VERIFIED (simulator states); DOCUMENTED BY TEAM (live `VALID`) |
| 6 | Blockchain service implements §5 (health, anchors, read-back, token, same txid) | VERIFIED (code + 20 offline tests); DOCUMENTED BY TEAM (live) |
| 7 | `npm run test:zcash` passes on testnet | DOCUMENTED BY TEAM PASS (not re-run: spends funds) |
| 8 | Measured submit latency < `BLOCKCHAIN_ANCHOR_TIMEOUT_MS` with margin | DOCUMENTED BY TEAM PASS (2.5 s) |
| 9 | Full 7-step demo through the browser with real Zcash → `VALID`, then `INVALID` ×2 | DOCUMENTED BY TEAM PASS; video PENDING |
| 10 | Privacy checks in the browser Network tab | VERIFIED PASS (simulator); testnet NOT TESTED |
| 11 | Final submission audit (secrets, README, commit SHA) | NOT RUN: needs final `main` |

# MedSec — Integration Readiness Report (Phase A, preliminary)

**Date:** 2026-12-19 · **Tested commit:** `154079ec8039b7260d416e6d9d77a4f8d1937a58` (`feature/api`) · **PR:** [#1](https://github.com/TOOleksandr-0101/MedSec/pull/1), open, mergeable, not merged, 0 reviews

Status labels: **PASS** verified · **FAIL** executed and failed · **BLOCKED** dependency unavailable · **NOT RUN** · **SIMULATED** verified only against a simulator · **PENDING** awaiting implementation or confirmation.

> Estimated readiness below is an internal estimate, **not** an official judging score.

## 1. Repository state

| Item | Value |
|---|---|
| Remote branches | `main` (`760ec76`, skeleton only) and `feature/api` (`154079e`) |
| `feature/ui`, `feature/zcash` | **not pushed yet**: no frontend or blockchain code on GitHub |
| Repository visibility | public |
| Merge conflicts PR #1 → `main` | none (`mergeable_state: clean` at the previous head; `main` unchanged since) |
| Files outside `backend/` changed by `feature/api` | `README.md`, `docs/api.md`, `.gitignore` |
| `frontend/`, `blockchain/` | untouched (`.gitkeep` only) |

## 2. Baseline validation (actual results)

| Check | Command | Result |
|---|---|---|
| Unit + integration tests | `npm test` | **PASS**: exit 0; 109 passed, 0 failed, 1 skipped (real-Zcash e2e, PENDING) |
| Type check | `npm run typecheck` | **PASS**: exit 0, 0 errors |
| Dependencies | `npm audit` (all deps) | **PASS**: 0 vulnerabilities |
| Clean install | fresh clone of `154079e`, `npm ci` | **PASS**: exit 0 |
| DB init + demo accounts | `npm run db:init` | **PASS**: 5 accounts, key file mode `0600` |
| Startup + health | `npm run dev` / `GET /api/health` | **PASS**: HTTP 200 |
| Missing / invalid config | no key, short key, bad URL, no seed password | **PASS**: exit 1, readable message, no secret values (stack trace removed in this phase) |
| Persistence after restart | issue → restart → read private data | **PASS**: `integrity: PASS`, session and anchor status preserved; key file unchanged after re-seed |
| Env overrides `.env` | `DATABASE_PATH=/tmp/… PORT=3102` | **PASS** |
| Node.js 22.13 (declared minimum) | tests under Node 22.13 | **NOT RUN**: only Node 26 installed; downloading another runtime was blocked by the environment |
| Simulator demo (live processes) | `npm run demo`, incl. `DEMO_CREDENTIAL_ID` | **SIMULATED**: step 4 `INDETERMINATE`, step 6 `INVALID`, unauthorized `404`/`INVALID`, step 7 `403`/`INVALID` |

## 3. API contract compatibility

| Aspect | Result |
|---|---|
| Endpoints (paths and methods) | **PASS**: 20/20 in `docs/api.md` §4 match the routes |
| Auth and roles per endpoint | **PASS**: `requireAuth`/`requireRole` match the legend in §4 |
| Object-level authorization | **PASS**: covered by tests; foreign objects → `404` |
| Request/response schemas, status codes, error envelope | **PASS**: covered by 109 tests; earlier review mismatches were resolved in v0.4 |
| Blockchain service schemas (§5) | **PASS** (client side): strict Zod validation; tested against the simulator and malformed responses |
| Contract changes in this phase | v0.4 → **v0.4.1, non-breaking**: timeout semantics, a recommended idempotent `POST /anchors` (pending `feature/zcash` agreement), and the evidence model. No request or response shape changed |

## 4. Defects found and fixed in Phase A

| # | Severity | Defect | Fix | Test |
|---|---|---|---|---|
| 1 | Medium | `POST /anchors` shared the 5 s read timeout. A real shielded broadcast can exceed it, and on timeout the API said "Nothing was recorded" although the tx may have been broadcast. A user retry could create a duplicate transaction | Separate `BLOCKCHAIN_ANCHOR_TIMEOUT_MS` (60 s); timeout message says the outcome is unknown; never auto-retried; the service is recommended to be idempotent | `blockchain-client` › split timeouts, ambiguous anchor timeout |
| 2 | Low | Demo waited at most ~120 s for confirmation (testnet block target ≈ 75 s, high variance) | Bounded configurable polling (default 600 s), measured latency, explicit pending/failure output, honest `DEMO_CREDENTIAL_ID` mode | live demo runs |
| 3 | Low | Config errors printed a stack trace | Readable message, exit 1 | manual (fresh clone) |
| 4 | Doc | `DEFENSE.md` claimed the blockchain stops a clinic from issuing another version | Corrected: the blockchain detects alteration of an anchored credential; it does not prevent new credentials | — |
| 5 | Doc | Handoff suggested an explorer lookup as acceptance evidence | Clarified: an explorer cannot show a shielded memo; the commitment comparison is the evidence | — |
| 6 | Test gap | No explicit tests for a wrong disclosure salt, a modified signature, logs, or raw blockchain traffic | Added 5 tests (incl. a capturing proxy and console capture) | `verification`, `blockchain-client` |

Process note: early in this phase, test servers were stopped with a process-name match (`pkill -f "tsx src/server.ts"`), which would also have stopped a developer's own backend if one was running. Since then only processes on dedicated QA ports have been stopped.

## 5. Integration review (no code change needed unless noted)

| Topic | Finding |
|---|---|
| Cookies | `HttpOnly`, `SameSite=Strict`, `Path=/api`, no `Domain`, `Max-Age` 8 h. `Secure` only when `NODE_ENV=production`; over plain HTTP the browser may then drop the cookie, so use `development` locally |
| Vite proxy | `/api → :3001` keeps cookies same-origin. The proxy forwards the browser's `Origin: http://localhost:5173`, which is in `ALLOWED_ORIGINS` |
| CORS | Only allow-listed origins, credentials allowed, methods GET/POST, header `Content-Type`. Direct cross-origin calls also work with `credentials: "include"`, but the proxy is recommended |
| CSRF | Origin allow-list on every POST (incl. login) + JSON only + SameSite. Do not weaken it for integration: add the UI origin to `ALLOWED_ORIGINS` instead |
| Query strictness | Unknown query parameters → `400` (e.g. cache-busters). The frontend must send only documented parameters |
| Session expiry | `401` on any call → redirect to login (idle 60 min, absolute 8 h, logout invalidates server-side) |
| Blockchain auth / timeout / duplicates / pending / unavailable / wrong commitment | Covered by tests; see `QA.md` §3. Fix #1 above applies |
| Simulator | Keeps transactions in memory: restarting it makes earlier anchors `failed` after 10 min |

## 6. Blockchain timeout assessment

| Stage | Backend behavior | Timeout |
|---|---|---|
| Construction + broadcast | inside `POST /anchors` | `BLOCKCHAIN_ANCHOR_TIMEOUT_MS` = 60 s (configurable up to 300 s) |
| Accepted | `202`, `submitted`, txid stored | — |
| Pending confirmation | `UNAVAILABLE` → `INDETERMINATE` | demo polls up to `DEMO_CONFIRM_TIMEOUT_S` (600 s) |
| Confirmed | `confirmed` once ≥ 1 confirmation **and** the memo commitment matches | — |
| Commitment verification | every verification re-reads the service | `BLOCKCHAIN_TIMEOUT_MS` = 5 s |

**Real latency: NOT MEASURED.** The real service does not exist yet. `npm run test:zcash` and `npm run demo` print measured submit latency and time to confirmation; record the numbers here once they are available. Whether 60 s and 5 s are sufficient depends on the wallet tooling (e.g. whether the service syncs before sending or before reading a memo). **PENDING.**

## 7. Remaining blocked / pending tasks

| Task | Status | Blocked by |
|---|---|---|
| Real Zcash e2e (`npm run test:zcash`), latency measurement, memo read-back | BLOCKED | `feature/zcash` service |
| Browser e2e checklist (`QA.md` §5) | BLOCKED | `feature/ui` |
| Full 3-service demo with `VALID` | BLOCKED | both |
| Node 22.13 compatibility run | NOT RUN | requires installing Node 22 locally |
| Idempotent `POST /anchors` | PENDING | agreement with `feature/zcash` |
| Team member names in README, repository license | PENDING | team decision |
| PR #1 review and merge | PENDING | team approval |
| Final submission audit (final SHA, video link) | PENDING | integration |

## 8. Preliminary readiness by judging criterion

| Criterion (weight) | Verified evidence | Missing | Risks | Estimate |
|---|---|---|---|---|
| **Functionality (30%)** | Backend workflows for all 3 roles PASS (109 tests, live simulator demo) | Frontend; integrated 3-service flow | Integration time before the deadline; cookie/proxy setup | Backend high; overall **low–medium** until the UI is merged |
| **Use of Zcash (25%)** | Commitment-only design; strict evidence model; client and timeouts tested (SIMULATED) | Any real testnet transaction | Highest risk: without it, no `VALID` and little Zcash evidence | **Low** until `test:zcash` passes |
| **Usefulness & Creativity (20%)** | Field-level, time-limited, revocable student consent; real admission use case (086/u) | UI to show it | Judges need to see it in the UI or video | Medium–high |
| **Privacy & Security (15%)** | AES-GCM, Ed25519, salted digests, RBAC + object-level checks, CSRF, adversarial review, private-data leak tests (API, logs, blockchain traffic) | Browser-level checks; key management beyond disk | Documented trust assumptions | **High** |
| **Code & Docs (10%)** | Typed code, 110 tests, contract, README, QA, DEMO, DEFENSE, handoff; reproducible fresh install | Team names, license, final README status once integrated | Docs drifting from the final integration | **High** |

## 9. Recommended next actions

1. **feature/zcash (critical):** push the branch early, even partial. Implement §5 and pass `npm run test:zcash` on testnet. Consider idempotent `POST /anchors`.
2. **feature/ui (critical):** push the branch early. Use the Vite proxy and the rendering rules in `TEAM_HANDOFF.md` §5; walk through the `QA.md` §5 browser checklist.
3. **Team:** review and approve PR #1 so that teammates' branches can base on `main` with the contract. Add team names; decide the license.
4. **Phase B (integration lead):** once both branches are pushed, run the 3-service flow, `test:zcash`, latency measurement, browser checklist and final audit; update this report.
5. **Before recording:** pre-anchor one credential on testnet so `DEMO_CREDENTIAL_ID` can be used if blocks are slow (`DEMO.md` §0).

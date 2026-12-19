# MedSec — Integration Readiness Report (Phase B1: frontend + backend, simulator)

**Date:** 2026-12-19 · **Tested commits:** backend `9c5bd7abe2865e926dacb28d7869a5f93fbf2e12` (`feature/api`, PR #1) + frontend `744a16f7d2ff6e580d7cc136918eaea9169ff0de` (`feature/ui`, PR #2), merged locally in a disposable clone (not pushed). The only later backend change in this phase is `backend/.env.example` (see §6).

Status labels: **PASS** executed and verified · **FAIL** executed and failed · **BLOCKED** dependency unavailable · **NOT RUN** · **SIMULATED** verified only against the simulator · **PENDING** awaiting implementation, authorization or confirmation.

> The readiness estimates in §10 are internal estimates, **not** official judging scores.
> **Full integration is not claimed.** No genuine Zcash service exists yet. Every blockchain result below comes from the development simulator.

## 1. Repository state

| Item | Value |
|---|---|
| Remote branches | `main` `760ec76` (skeleton), `feature/api` `9c5bd7a`, `feature/ui` `744a16f` |
| `feature/zcash` | **not pushed**: no blockchain service code exists on GitHub |
| PR #1 `feature/api` → `main` | open, mergeable (`clean`), 0 reviews, not merged |
| PR #2 `feature/ui` → `main` | open, mergeable (`clean`), 0 reviews, not merged; touches only `frontend/` |
| Overlap / conflicts between PR #1 and PR #2 | no shared files; `git merge-tree` and a local merge: no conflicts |

## 2. Test environment

- Disposable clone under `/tmp`, local merge of both heads. The developer's working copy, database and `.env` were not used.
- Fresh SQLite DB, fresh issuer keys, random `DATA_ENCRYPTION_KEY`, service token and demo password (never printed).
- Ports: simulator `:4000`, backend `:3001`, Vite `:5173` (none were in use). Only processes started for QA were stopped, selected by port and working directory.
- macOS, Node.js 26.13.0, npm, Google Chrome (stable channel). Node 22.13 (declared minimum): **NOT RUN** (see §9).
- The judge startup procedure (root `README.md` §13–§16) was then re-run verbatim on a second fresh clone, with the same results.

## 3. Automated results (actual)

| Check | Backend | Frontend |
|---|---|---|
| `npm ci` | PASS | PASS |
| `npm run typecheck` | PASS (0 errors) | PASS (`tsc -b`, 0 errors) |
| `npm test` (no services) | PASS: 109 passed, 1 skipped (`test:zcash`) | PASS: 32 passed, 1 skipped (real-backend DOM test needs a password) |
| `npm test` + `MEDSEC_TEST_PASSWORD`, live simulator stack | n/a | **FAIL on Node 26**: 32 passed, 1 failed (environment, §4.2). **PASS** with `NODE_OPTIONS=--no-experimental-webstorage`: 33 passed |
| `npm run build` | n/a (tsx) | PASS (311 kB JS, 97.8 kB gzip) |
| `npm audit` | PASS: 0 vulnerabilities | PASS: 0 vulnerabilities |
| Playwright `npx playwright test` | n/a | main workflow **PASS**; mobile scenario **FAIL** (test defect, §4.1); real-testnet scenario skipped (opt-in) |

These reproduce the numbers reported by the frontend developer (109 backend, 33 frontend), except the browser runs. See §4.

## 4. Playwright investigation

The frontend report recorded 2 Playwright failures: "Chrome launch, SIGABRT, sandbox EPERM". That was an environment problem of the earlier host. On this host Chrome launches normally (`channel: "chrome"`; Google Chrome must be installed).

| # | Test | Result here | Classification |
|---|---|---|---|
| 1 | `workflow.spec.ts` › clinic → student → university → modified copy → access revocation | **PASS** (real Chrome, 3 isolated contexts, no page errors, `localStorage` empty after logout) | — |
| 2 | `workflow.spec.ts` › mobile navigation, responsive login, disconnected service | **FAIL** | **Test defect**, not a product bug. The `login()` helper waits for a visible "Sign out" button; at 390 px it sits inside the collapsed navigation. The snapshot shows a successful login. A local one-line change (accept "Open navigation" as the signed-in signal) made it pass, then was reverted; `feature/ui` was not modified |
| 3 | `real-testnet.spec.ts` | skipped | Needs `MEDSEC_REAL_TESTNET=1` and a confirmed real credential: **BLOCKED** |

### 4.2 DOM integration test on Node ≥ 25

`test/integration/workflow.test.tsx:212` fails with `TypeError … reading 'length'` on Node 26. Node ≥ 25 exposes a native `localStorage` global that is `undefined` without `--localstorage-file`, and it shadows jsdom's. All seven workflow steps pass before the final assertion. With `NODE_OPTIONS=--no-experimental-webstorage`: 33/33. The frontend developer used Node 24, where this does not occur. **Environment issue**; fix requested (§7).

## 5. Integration, privacy and authorization (live, simulator)

All runs used synthetic data. A unique random marker was placed in the private clinical notes of each credential.

| Scenario (through the Vite proxy) | Expected | Actual |
|---|---|---|
| Login, all 5 accounts, `Origin: http://localhost:5173` | 200 + `HttpOnly; SameSite=Strict; Path=/api` cookie | **PASS** |
| Login with `Origin: http://127.0.0.1:5173` (the URL Vite prints) | — | **403** with the old example config → fixed in `.env.example` (§6) |
| Clinic issues, anchors | 201; 202 `simulation/submitted`, `explorerUrl: null` | **SIMULATED/PASS** |
| Second anchor while submitted | 409 | **PASS** |
| Student grants without a mandatory claim | 400 | **PASS** |
| University presentation | only `holderName`, `fitForStudy` values + salts; other claim names appear only as salted digest keys | **PASS** |
| University → `/credentials/:id/private` | 403 | **PASS** |
| Other university → presentation / submits copied presentation | 404 / `INVALID` (`ACCESS_GRANT: FAIL`) | **PASS** |
| Verify before confirmation | `INDETERMINATE` (`BLOCKCHAIN_ANCHOR: UNAVAILABLE`) | **PASS** |
| Verify after simulated confirmation | `INDETERMINATE` (`BLOCKCHAIN_ANCHOR: SIMULATED`), never `VALID` | **SIMULATED** |
| Tampered `fitForStudy` | `INVALID` (`DISCLOSURE_INTEGRITY: FAIL`) | **PASS** |
| Student revokes grant → university fetch / re-verify | 403 / `INVALID` (`ACCESS_GRANT: FAIL`) | **PASS** |
| Clinic revokes credential → verify | `INVALID` (`REVOCATION: FAIL`) | **PASS** |
| Audit scopes | university sees only university actors | **PASS** |
| Marker leak scan: all HTTP responses, backend/simulator/Vite logs, SQLite file | marker only in the student's own `/private` response | **PASS** (0 hits elsewhere, incl. 0 in the DB file: encrypted) |
| **Browser** network capture (QA-only Playwright spec, 3 roles, 27 API responses) | no marker, private field names or undisclosed values outside the holder's explicit `/private` view; no readable session cookie; empty `localStorage` | **PASS**. Positive control: marker seen only in `/api/credentials/<id>/private` |
| UI labels | `SIMULATED — not on Zcash` in header, anchor box, result; amber `INDETERMINATE`; red `INVALID` | **PASS** (Playwright) |
| Backend stopped while UI runs | — | proxy returns `500` with empty body. The UI shows "Cannot connect" at login; elsewhere a raw parser message is possible (L3) |

## 6. Defects found and fixes in this phase

| # | Severity | Where | Defect | Action |
|---|---|---|---|---|
| B1 | Medium | backend config example | The Vite dev server prints `http://127.0.0.1:5173`; the backend allowed only `http://localhost:5173` → login `403` | **Fixed (backend):** `.env.example` lists both loopback origins. Exact match stays in place: other ports and foreign origins remain `403` (verified) |
| M1 | Medium | `frontend/test/e2e/workflow.spec.ts:12` | Mobile scenario fails (test helper) | Requested from frontend developer |
| M2 | Medium | `frontend/package.json` dev script | Prints an origin the default backend config rejects | Requested (`--host localhost`). B1 mitigates |
| L1 | Low | `frontend/test/integration/workflow.test.tsx:212` | Crash on Node ≥ 25 | Requested |
| L2 | Low | `frontend/package.json` | No `engines` | Requested |
| L3 | Low | `frontend/src/api.ts:44` | Non-JSON error bodies surface as parse errors | Requested |
| L4 | Low | `frontend/src/anchorSubmission.ts` | Ambiguous-anchor guard is per tab | No frontend change. Real fix is service idempotency (§8) |

No critical or high defects were found in either PR. No authorization, privacy or security check was weakened. The full structured review for PR #2 is prepared for the frontend developer.

## 7. Merge recommendations

| | PR #1 `feature/api` | PR #2 `feature/ui` |
|---|---|---|
| Reviewed SHA | `9c5bd7a` (+ this report and `.env.example`) | `744a16f` |
| API compatibility | defines v0.4.1; 20/20 endpoints match | types match the backend serializers; 18 of 20 endpoints are used, with documented query parameters only (`GET /credentials/:id` and `GET /issuers/:orgId/keys` are unused) |
| Tests | 109 pass / 1 skipped; audit 0 | 33/33 with the Node flag; Playwright 1 pass, 1 test-defect fail |
| Security findings | none open (adversarial review fixed earlier) | none critical/high; L3/L4 low |
| Conflicts | none | none |
| Critical blockers | none | none |
| Required fixes before **final submission** | none | M1, M2, L1 (test and dev-ergonomics) |
| Non-blocking limitations | real Zcash pending; Node 22 not run; idempotent `POST /anchors` pending | real-testnet scenario pending; claims in its report about Playwright need updating |
| **Recommendation** | **APPROVE WITH NON-BLOCKING LIMITATIONS** (author's self-assessment; a teammate must review) | **APPROVE WITH NON-BLOCKING LIMITATIONS** |

**Merge order:** PR #1 first (contract and backend that the UI depends on), then PR #2 (frontend only, no conflicts), later `feature/zcash`. Both merges require explicit team approval. Nothing was merged by QA.

## 8. Blockchain timeout recovery and coordination request

**Assessment (backend + frontend together):** conservative and consistent.

- Backend anchor timeout: 60 s. Frontend transport timeout: 75 s, so the UI always receives the backend's answer.
- After an ambiguous timeout the backend returns `503` ("may still have been broadcast") and never retries.
- The UI disables new submissions until a status check finds a txid, or until the wallet owner explicitly confirms that nothing was broadcast.
- A concurrent second POST returns `409`. Status updates are bound to the stored txid.
- **Residual risk:**
  - the UI guard is per tab, and the backend does not persist an "ambiguous" state;
  - a different tab or account can therefore resubmit after a `503`;
  - the only robust fix is on the service side.

**Coordination request for the blockchain developer (`feature/zcash`); not yet agreed:**

1. Implement `docs/api.md` §5 exactly: `GET /health`, `POST /anchors`, `GET /anchors/:txid`, `X-Service-Token`, and an honest `mode` (`zcash-testnet`).
2. **Make `POST /anchors` idempotent per commitment.** Persist `commitment → pending` before broadcasting and `commitment → txid` after. A repeated request for the same commitment returns the existing txid (`200`/`202`) and never broadcasts twice. If this is not feasible, say so; the backend would then need a persisted "ambiguous" anchor state, which is a contract change (v0.5) and must be agreed.
3. Return from `POST /anchors` within 60 s, or tell us the measured latency so `BLOCKCHAIN_ANCHOR_TIMEOUT_MS` can be adjusted. Keep wallet sync out of the request path if possible.
4. Answer `GET /anchors/:txid` within 5 s, returning the commitment **read back from the memo** and the confirmation count.
5. Push the branch early, with start commands, env variable names (no values), the chosen transaction type and wallet tooling.
6. The wallet owner funds the testnet wallet and explicitly authorizes the test transactions. Never commit seeds, spending or viewing keys.
7. After the first confirmed transaction, keep one confirmed synthetic credential as the honest backup for the demo (`DEMO_CREDENTIAL_ID`).

## 9. Acceptance criteria (`QA.md` §7)

| # | Criterion | Tested SHA | Method | Status | Evidence / remaining dependency |
|---|---|---|---|---|---|
| 1 | Backend tests, typecheck, audit clean | `9c5bd7a` | fresh clone ×2 | **PASS** | 109/1 skipped, 0 errors, 0 vulns. Node 22.13 **NOT RUN** (only Node 26 available; installing another runtime was blocked here) |
| 2 | Clean install + health 200 | `9c5bd7a` | fresh clone ×2 | **PASS** | `GET /api/health` 200 directly and via Vite |
| 3 | Vite proxy + login cookie | merge of `9c5bd7a`+`744a16f` | curl via :5173, Playwright | **PASS** | cookie attributes verified; `127.0.0.1` origin fixed in `.env.example` (B1) |
| 4 | Three role flows in the UI | same | Playwright (real Chrome) + DOM integration | **SIMULATED** | all 7 steps pass against simulator; real anchor BLOCKED |
| 5 | UI renders `VALID` / `INVALID` / `INDETERMINATE` + simulation label | same | Playwright, component tests | **SIMULATED** | `INVALID`, `INDETERMINATE`, label: live. `VALID`: component test only; a live `VALID` needs real Zcash |
| 6 | Blockchain service implements §5 | — | — | **BLOCKED** | no `feature/zcash` |
| 7 | `npm run test:zcash` passes | — | — | **BLOCKED** | service + funded wallet + owner authorization |
| 8 | Measured latency below timeouts | — | — | **BLOCKED** | real service |
| 9 | Full 7-step browser demo with real Zcash | — | — | **BLOCKED** | real service. The simulated equivalent passes (row 4) |
| 10 | Browser Network privacy checks | merge | Playwright network capture + HTTP scan | **SIMULATED** | PASS with the simulator; repeat once on testnet |
| 11 | Final submission audit | merge | history secret scan, tracked-file scan | **PENDING** | scans clean so far (no keys, `.env`, DB, wallet files; only `.env.example`). Final SHA, names, license, video pending |

Criteria 6–9 depend **only** on genuine Zcash. Criteria 5, 10 and 11 need one final re-run after it.

## 10. Preliminary readiness by judging category (internal estimate)

| Category (weight) | Verified evidence | Missing | Risks / recommended fixes | Estimate |
|---|---|---|---|---|
| **Functionality (30%)** | Complete UI for 3 roles; backend 109 tests; browser workflow passes end to end (simulator); fresh-clone procedure reproducible; conservative error handling | Real anchor in the flow | Mobile test, dev-host origin (fixes requested) | **Medium–high** |
| **Use of Zcash (25%)** | Commitment-only, memo design; strict evidence model; timeouts and ambiguity handling; simulation never shown as Zcash | Any real testnet transaction, memo read-back, confirmation handling on testnet | **Highest risk.** Without it no `VALID`, and Zcash usage is only designed, not demonstrated | **Low** until `test:zcash` passes |
| **Usefulness & Creativity (20%)** | Field-level, time-limited, revocable student consent; real admission use case; clear UI | Video | — | **Medium–high** |
| **Privacy & Security (15%)** | AES-GCM, Ed25519, salted digests, RBAC + object checks, CSRF, sessions; browser network capture clean; adversarial review | Key management beyond disk; metadata limits documented | Trust assumptions documented in README | **High** |
| **Code & Docs (10%)** | Typed code, 110 + 33 tests, Playwright, contract, README, QA, DEMO, DEFENSE, this report | Team names, license, official template check | Docs must be updated after Zcash | **High** |

## 11. Final submission checklist

| Item | Status |
|---|---|
| Repository access (public, correct remote) | PASS |
| Final commit SHA recorded | PENDING (after merges) |
| PR #1 and PR #2 approved by the team | PENDING |
| No merge conflicts | PASS (as of `9c5bd7a` + `744a16f`) |
| No committed secrets / private keys / wallet credentials / DB files | PASS (history + tracked-file scan; repeat on final SHA) |
| No real patient information | PASS (synthetic only) |
| Confirmed team member names | **PENDING: blocker.** Names unknown to QA; not invented |
| Confirmed licensing decision | **PENDING: blocker.** Team decision |
| Complete root README | PASS for current state; Zcash sections PENDING |
| Accurate AI assistance disclosure | PASS (backend: Claude; frontend: OpenAI Codex, per `frontend/README.md`) |
| Third-party attribution | PASS (backend + frontend dependencies listed) |
| Working installation and startup commands | PASS (simulator; verified on a fresh clone). Real Zcash: PENDING |
| Reproducible automated tests | PASS backend. Frontend: PASS with the Node flag; Playwright mobile FAIL until M1 is fixed |
| Successful browser demonstration | SIMULATED |
| Genuine Zcash transaction evidence | BLOCKED |
| Verified commitment comparison (memo = payload hash) | BLOCKED |
| Accurate privacy and security claims | PASS (README wording reviewed) |
| Three-minute demonstration video | PENDING (plan: `backend/DEMO.md` §4) |
| Known limitations documented | PASS |
| Official submission requirements satisfied | **PENDING:** the official template was not available to QA; verify against it |

## 12. Remaining genuine Zcash dependencies (exact)

1. Push `feature/zcash` with a service implementing §5 (§8 items 1–5).
2. Funded testnet wallet, and **explicit authorization from the wallet owner** for each test transaction.
3. Run `cd backend && ZCASH_E2E=1 npm run test:zcash` against it (see `QA.md` §6). Record submit latency and time to confirmation in §8.
4. Live 3-service browser run: `VALID` with 7 × PASS, network capture repeated, `real-testnet.spec.ts` with `MEDSEC_REAL_TESTNET=1`.
5. Update component statuses in the root README and this report; final audit on the final SHA.

## 13. Recommended next actions

1. **Frontend developer:** fix M1, M2, L1 (+ L2, L3 optional), then update `frontend/INTEGRATION_READINESS.md` (the mobile scenario has not passed yet).
2. **Blockchain developer:** answer the §8 coordination request; push the branch.
3. **Team:** review PR #1 and PR #2; merge PR #1, then PR #2. Provide team names and the license decision.
4. **Owner:** run the backend suite once on Node 22.13 (`nvm use 22.13 && npm ci && npm test`) to close the NOT RUN item.
5. **Phase B2** only when the Zcash service exists and the wallet owner authorizes transactions.

## Appendix: Phase A (backend only, `154079e`)

Clean install, tests, readable config errors, persistence after restart and env overrides all **PASS**. Phase A defects fixed:

- a separate 60 s anchor timeout, with ambiguous-outcome messaging;
- bounded demo polling;
- a readable config error;
- two documentation overstatements;
- 5 added tests.

Process note: early in Phase A, test servers were stopped by a process-name match, which could also have stopped a developer's own server. Since then only QA processes are stopped, selected by port and working directory.

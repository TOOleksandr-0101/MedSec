# MedSec frontend integration readiness

Date: 2026-12-20, Astana time. Branch: `feature/ui`. PR: [#2](https://github.com/TOOleksandr-0101/MedSec/pull/2). No merge performed.

## Reviewed baseline

| Item | Revision |
| --- | --- |
| Verified implementation | `de61a91844efa5ee414350059ae6b161f44eb566` |
| Backend tested | `2f2949aab01fe75e07faf158e6f47c59bde25a15`, `origin/feature/api`, PR #1 |
| Previous frontend baseline | `2c35aaf50eb66d306c3954af73a9e269ec67a90c` |
| Previous backend baseline | `9c5bd7abe2865e926dacb28d7869a5f93fbf2e12` |
| Approved API | v0.4.1, unchanged |

This documentation follows the implementation commit. The PR description records the complete delivery SHA; `git rev-parse feature/ui` resolves it. PR #1 and PR #2 were both open and unmerged when checked during this review. Clean merged-main acceptance still requires team approval and both merges.

Read backend INTEGRATION_READINESS.md, QA.md, TEAM_HANDOFF.md, shared docs/api.md, the frontend report and recording runbook, and PR #2's published review. Phase B1 changes root/backend documentation and backend/.env.example (both exact local loopback origins). It changes no routes, validation schemas, JSON envelopes or API contract. No backend, blockchain or shared-contract files were modified by this review.

## Review findings

| Finding | Resolution | Evidence |
| --- | --- | --- |
| M1: mobile authentication assertion | Wait for a visible Sign out or Open navigation control, then require successful auth/me and the expected account email. Full workflow and mobile assertions retained | Test helper inspected; browser execution blocked at Chrome launch, before helper execution |
| M2: localhost consistency | Both npm dev command and Vite server host use localhost. Proxy target remains localhost:3001 | Vite prints localhost:5173; health 200 and three-role cookie authentication pass through proxy; foreign Origin rejected with 403 |
| L1: Node 26 storage assertion | Read the existing Vitest jsdom instance's actual window storage, verify it owns the rendered document, and require localStorage.length=0 | Complete integration passes on Node 24 and 26 without experimental flags |
| L2: Node engines | package.json and lockfile declare node >=22.13.0, aligned with backend >=22.13 | Node 24.14.1 and 26.15.1 tested; minimum 22.13 not run |
| L3: non-JSON backend errors | Empty, malformed and HTML error bodies become friendly ApiError messages retaining HTTP status; valid backend errors retain code, message, requestId and details. Empty 401 still expires authenticated sessions; 204 remains supported | Eight new regressions plus existing envelope, session epoch and cancellation tests pass |

On Node 26, merely spelling the assertion as window.localStorage is insufficient with this Vitest environment: window and document.defaultView are both aliased to the Node global. The assertion therefore uses jsdom.window from the existing environment, not a newly created empty window. The first two attempted aliases reproduced the reported failure; the final implementation passes both runtimes with the real backend workflow enabled. No --no-experimental-webstorage or --localstorage-file flag was used.

## Actual final validation

Synthetic demo password supplied locally through MEDSEC_TEST_PASSWORD. No password values, cookie values, medical values or service tokens appear in this report. Backend and existing simulator were running against the isolated local synthetic database. The simulator reports simulation, not Zcash.

| Check | Runtime | Passed | Failed | Skipped | Result |
| --- | --- | --- | --- | --- | --- |
| npm ci | Node 24.14.1 / npm 11.11.0 | n/a | n/a | n/a | Exit 0, audit 0 vulnerabilities |
| npm run typecheck | Node 24.14.1 | n/a | n/a | n/a | Exit 0 |
| npm run build | Node 24.14.1 | n/a | n/a | n/a | Exit 0 |
| npm test, live backend + simulator | Node 24.14.1 | 41 | 0 | 0 | Six test files, integration executed |
| Full Vitest suite, live backend + simulator | Node 26.15.1 | 41 | 0 | 0 | Six test files, integration executed, no experimental flags |
| Desktop Playwright | Node 24.14.1 / Chrome | 0 | 1 | 0 | Chrome launch SIGABRT; host reports EPERM during cleanup, no workflow assertion executed |
| Mobile Playwright | Node 24.14.1 / Chrome | 0 | 1 | 0 | Same launch failure before mobile login |
| Opt-in real-testnet Playwright | Node 24.14.1 | 0 | 0 | 1 | Explicitly skipped: no confirmed real-testnet credential/service |
| Three-context launcher syntax | Node 24.14.1 | n/a | n/a | n/a | node --check scripts/demo-browser.mjs, exit 0 |

Node 26 was obtained through npm exec --package=node@26 and reported v26.15.1. The command executed node node_modules/vitest/vitest.mjs run with MEDSEC_TEST_PASSWORD. Node 26 clean installation, typecheck and build were not separately rerun; the successful clean install/typecheck/build above used Node 24. The minimum declared Node version remains unverified here.

The current standalone browser result is **0 passed, 2 failed launches, 1 skipped**, not two passing scenarios. No browser security restriction was disabled to bypass this host failure. Coordination request: the backend reviewer should rerun npm run test:e2e on their Chrome-capable environment against this delivery, with the same live simulator stack and locally supplied synthetic password. No teammate rerun is claimed until its actual results are returned.

## Authentication and sensitive data

Through the actual localhost:5173 Vite proxy, Clinic, Student and University each returned login 200, matching auth/me role, and logout 204. Cookies retained HttpOnly, SameSite=Strict and Path=/api. A foreign Origin remained rejected with HTTP 403. The proxy does not rewrite Origin or loosen backend checks.

The real-backend React integration executed issuance, simulator anchoring and confirmation, mandatory-claim disclosure, university verification, seven check rows, a modified-copy DISCLOSURE_INTEGRITY failure, grant revocation, presentation HTTP 403 after revocation, and logout. University requests never called the private-data endpoint. The synthetic holder name disappeared after logout and the actual browser-window localStorage remained empty.

Existing regression tests also pass for session changes, aborted/late responses, failed authorization reconfirmation, offline access loss, a 15-second freshness bound, revoked or expired grants, stale verification results and 90-day timer rearming. These tests are included in the 41 results above. No clinical data is persisted by the frontend. sessionStorage remains limited to UUID-based ambiguous-registration markers.

## Browser evidence and recording launcher

No current-commit browser workflow is claimed from this host because Chrome failed at launch. The backend PR #2 review previously executed desktop successfully against frontend 744a16f and backend 9c5bd7a. Its mobile case failed on the helper assertion; the reviewer reported a successful temporary one-line fix and reverted it. That historical evidence does not substitute for the requested final rerun.

Earlier interactive browser QA reviewed 1920x1080 recording clarity, seven check rows, selective disclosure, tamper rejection, offline data clearing and mobile 390x844 navigation/dialog overflow. Those are historical design checks; this review makes no layout or styling changes and does not describe them as new browser runs.

The recording launcher uses exactly http://localhost:5173 and three independent browser contexts at 1920x1080. Each authenticates before recording and now checks both expected role and email through auth/me. Its desktop Sign out assertion remains appropriate at that viewport. It prints no passwords, cookies or user objects and never broadcasts. Launcher source and syntax were reviewed; successfully opening all three windows on this host remains blocked by the documented Chrome limitation. Exact clicks and separate simulator/testnet procedures remain in demo/RECORDING_RUNBOOK.md.

## Blockchain and remaining dependencies

- No blockchain behavior or shared API was changed. Registration timeout remains 75 seconds, above the backend's 60 seconds. Ambiguous outcomes are never automatically retried. Pending, failed, confirmed, disconnected and simulation states remain distinct.
- The simulator remains explicitly labeled **SIMULATED — not on Zcash**, has no explorer link, and produces INDETERMINATE rather than VALID. Its in-memory state requires fresh credentials after a simulator restart.
- The separate opt-in real-testnet browser scenario uses an already confirmed synthetic credential, requires confirmed/testnet/zcash-testnet, seven checks, BLOCKCHAIN_ANCHOR=PASS and VALID, and asserts no anchor POST. It was not executed against real Zcash in this review. No real transaction was broadcast.
- Genuine acceptance still needs the blockchain team's approved service, correct memo read-back, an owner-authorized confirmed synthetic credential and a Chrome-capable host.
- The ambiguous-submission guard remains per tab (review L4). Durable idempotency belongs to the blockchain service and remains a team dependency; no frontend workaround claims cross-tab protection.
- Team approval and merging remain pending. A reliable simulator demo is supported by the real-backend tests; final desktop/mobile runner acceptance and real-testnet acceptance remain separate open items.

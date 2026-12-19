# MedSec frontend integration readiness

Date 2026-12-19, Astana time. Branch `feature/ui`. Pull request [#2](https://github.com/TOOleksandr-0101/MedSec/pull/2).

## Revisions

| Item | Revision |
| --- | --- |
| Latest verified implementation commit | `56492560ddb4e480353f01dea5daa29080e72cb4` |
| Backend tested | `9c5bd7abe2865e926dacb28d7869a5f93fbf2e12` on `origin/feature/api` |
| Approved API | v0.4.1 |
| Previous frontend review | `5d1fbf142596d775a05b4b310cbc70f3b055c421` |
| Previous backend test baseline | `d462dc2` with API v0.4 |

This report is delivered in a documentation-only follow-up commit. The PR description records the full delivery SHA, including this report. `git rev-parse feature/ui` resolves the latest delivery revision.

Main still contained the initial scaffold during this review. The backend was tested in a separate checkout. All frontend changes remain under `frontend/`. Backend files, blockchain files and the shared contract were left under their owners' control.

## Compatibility findings

v0.4.1 preserves the public API endpoint paths, JSON shapes, cookie authentication, role scopes, disclosure requirements and verification semantics from v0.4.

The backend now allows a 60-second anchor submission timeout, separate from its five-second status-read timeout. A submission timeout can mean the transaction was broadcast although MedSec received no transaction ID. The UI now waits up to 75 seconds and records an unresolved operation marker before making the POST. There are no automatic submission retries. Request rejection, known failure, pending confirmation, confirmed registration, unavailable service and simulation remain distinct.

The backend recommends idempotency by commitment, pending agreement with the blockchain team. The frontend does not assume it has been implemented. A MedSec `not_registered` read cannot prove that a timed-out transaction was never broadcast. Recovery therefore requires a service or wallet check by its owner before explicitly enabling another submission. Checking status or acknowledging that check never broadcasts a transaction.

A transaction ID or an explorer page alone does not prove a shielded memo commitment. Only the backend's complete verification pipeline determines authenticity. Simulated anchors remain labeled `SIMULATED — not on Zcash` and cannot yield a green VALID result.

The backend's preliminary Phase A report still describes frontend as unpushed. That is a historical snapshot. PR #2 and `origin/feature/ui` are the current frontend delivery.

## Commands and results

Node.js v24.14.1 and npm 11.11.0 were used. The existing local synthetic seed password was supplied through `MEDSEC_TEST_PASSWORD` without including its value in source, logs or this report.

| Layer | Command | Passed | Failed | Skipped | Result |
| --- | --- | --- | --- | --- | --- |
| Frontend clean install | `npm ci` | n/a | n/a | n/a | Exit 0 |
| Frontend typecheck | `npm run typecheck` | n/a | n/a | n/a | Exit 0 |
| Frontend Vitest | `npm test` with MEDSEC_TEST_PASSWORD | 33 | 0 | 0 | Six files passed, including real-backend DOM integration |
| Frontend build | `npm run build` | n/a | n/a | n/a | Exit 0 |
| Backend clean install | `npm ci` | n/a | n/a | n/a | Exit 0 |
| Backend typecheck | `npm run typecheck` | n/a | n/a | n/a | Exit 0 |
| Backend Vitest | `npm test` | 109 | 0 | 1 | Real-Zcash test explicitly skipped |
| Playwright runner | `npm run test:e2e` with MEDSEC_TEST_PASSWORD | 0 | 2 | 1 | Both failures occurred at Chrome launch before any workflow assertion. The opt-in testnet case was skipped |

The browser runner is BLOCKED on this host. Chrome exits with SIGABRT and the sandbox reports EPERM during cleanup. These two failed launches are reported separately from the passing DOM and backend suites. They have not been relabeled as passing or skipped workflows. Interactive browser QA used the available Chrome automation connection.

The real-backend DOM test executed issuance, simulator registration and confirmation, selective consent, backend verification, modified-copy integrity failure, revocation and a subsequent HTTP 403 presentation fetch. It was included in the 33 passed tests and was not silently skipped.

Earlier failing assertions encountered while adding regression coverage were corrected and the final complete Vitest run passed. The remaining failed executions are the two browser-launch failures above.

## Security and privacy regression coverage

| Scenario | Verified behavior | Evidence |
| --- | --- | --- |
| Browser goes offline | Disclosed claims and live result are cleared immediately | Interactive Chrome offline emulation and lifecycle tests |
| Backend unavailable or connection failure | Reconfirmation failure hides the presentation and reports unavailable access | Lifecycle tests with failed requests |
| Hung reconfirmation | A 15-second freshness deadline clears disclosed information | Fake-timer regression test |
| Recovery after connectivity failure | Session identity and active permission are checked before fetching the presentation again | Interactive Chrome recovery and lifecycle tests |
| Verification-only network failure | The cleared presentation is fetched again after a successful authorization check | Regression test |
| Access revoked during verification | Old generation results cannot restore the presentation or VALID state | Delayed-response regression and backend tests |
| Grant expires while open | Presentation is cleared and access becomes denied | Fake-timer regression test |
| Long consent duration | A 90-day deadline rearms at the 32-bit timeout limit instead of expiring early | 90-day timer regression test and browser creation of a 90-day grant |
| Different browser-session user | Identity mismatch hides data and expires or replaces the old workspace | Session identity regression and periodic auth reconciliation |
| Logout or navigation away | Requests are cancelled. Earlier-session responses are rejected by session epoch checks | API regression tests and integration logout |
| Browser Back after logout | Login screen remains visible | Interactive Chrome |
| Stale verification result | Cleared before another verification, on access loss, and after 30 seconds | Lifecycle tests |
| University private notes | University code uses granted presentations and never requests the private medical endpoint | Real-backend DOM request assertions |

The UI stores medical values in React memory. localStorage remains unused. sessionStorage holds only UUID-based unresolved-registration markers. These markers preserve transaction-submission uncertainty across dialog reopens and page reloads. They contain no clinical information, passwords, tokens or keys.

Access revocation cannot erase copies previously received by an institution. The sharing form explains that limit. Document authenticity and medical eligibility remain separate. A valid credential may contain fitForStudy=false.

## Blockchain readiness

| Situation | Frontend behavior | Evidence |
| --- | --- | --- |
| Submission takes 60 seconds | Busy state stays active. Duplicate clicks are blocked. Transport timeout is 75 seconds | Fake-time hook test |
| Submitted transaction | Polls the anchor approximately every five seconds | Real-backend DOM flow and existing monitoring |
| Ambiguous timeout or connection loss | Further submission is disabled, including after remount. Status reads do not automatically broadcast | Regression tests |
| No MedSec transaction after ambiguous timeout | Remains unresolved until wallet-owner check | Regression test |
| Service confirms an existing transaction | Reconciles the known transaction and updates its status | Regression test |
| Operator confirms no broadcast | Enables a later explicit POST. The recovery action itself sends nothing | Regression test |
| Known failed anchor | Displays failure and permits an explicit submission when there is no unresolved outcome | Existing anchor state handling |
| Confirmed real anchor | Shows provided network, confirmations, TXID and safe HTTPS explorer link | Component behavior. Real service acceptance remains pending |
| Missing service | Health reports disconnected. Registration errors remain actionable and conservative | Network component tests and backend failure tests |
| Simulation | Explicit simulation label, no explorer link, INDETERMINATE result | Component, real-backend DOM and interactive Chrome tests |

## Browser and visual evidence

Interactive Chrome QA ran against the updated backend and simulator at localhost:5173.

- Reviewed the two-column disclosure preview and mandatory checked fields. Created a 90-day synthetic grant.
- Reviewed a real backend presentation containing exactly the two authorized claims.
- Rendered all seven checks. Simulation returned INDETERMINATE with BLOCKCHAIN_ANCHOR=SIMULATED.
- Tested a modified local copy. The backend returned INVALID and DISCLOSURE_INTEGRITY=FAIL.
- Emulated offline networking while a presentation and result were open. Both were hidden. Restoring the connection fetched the presentation again after checks, without restoring the old verification result.
- Signed out and navigated Back. The login screen remained visible.
- Checked desktop modal positioning at a 1512 × 827 viewport. The 720-pixel dialog was centered at x=396, y≈171.
- Checked mobile dialogs, history and navigation at 390 × 844. Document scroll width equaled 390. The dialog's scroll and client widths both equaled 354, with no horizontal overflow.
- Darkened muted text for readability and restored native modal centering after the CSS reset.
- After the clean final reload, the captured browser error/warning log was empty.

Vite file watching initially served a cached stylesheet in this sandbox. Restarting the task-owned server and enabling local polling loaded the current source. The centered desktop and mobile measurements above were taken after that restart. This is recorded so an earlier cached view is not treated as evidence of the final CSS.

## Opt-in real-testnet browser acceptance

`test/e2e/real-testnet.spec.ts` is separate from the simulator workflow. It is skipped unless `MEDSEC_REAL_TESTNET=1`, `MEDSEC_TEST_PASSWORD` and `MEDSEC_REAL_CREDENTIAL_ID` are supplied.

It uses an already confirmed synthetic credential belonging to the demo student and clinic. It reads the anchor, requires confirmed/testnet/zcash-testnet and at least one confirmation, shares the credential through the existing consent flow, and requires VALID and BLOCKCHAIN_ANCHOR=PASS in the university UI. It asserts that no anchor POST was requested. No real transaction was broadcast during this frontend QA.

The wallet owner must independently authorize the original registration. This scenario has been prepared but not executed against real Zcash.

## Remaining issues and dependencies

1. Standalone Playwright requires a host that permits launching Chrome. Its two simulator scenarios still need a successful runner execution there.
2. Real testnet acceptance requires the blockchain team's approved service, a wallet-owner-authorized and confirmed synthetic credential, and correct memo read-back. Real latency and real VALID remain unverified here.
3. Idempotent submission remains a proposal pending blockchain-team agreement. UI recovery relies on the wallet owner's operational check when no transaction ID was received.
4. Backend, frontend and blockchain PRs require team review before merging. Main remains a separate integration responsibility.
5. The prototype retains the backend's documented trust assumptions and synthetic-only scope. The changes do not certify production security or regulatory compliance.

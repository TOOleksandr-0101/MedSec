# MedSec demonstration preparation status

Date 2026-12-19, Astana time. Frontend branch feature/ui, PR #2. This report supplements frontend/INTEGRATION_READINESS.md.

## Repository and compatibility

GitHub PR metadata was checked directly during this preparation.

| Item | Actual state |
| --- | --- |
| Backend PR #1 | Open, unmerged, mergeable. Head 9c5bd7abe2865e926dacb28d7869a5f93fbf2e12 |
| Frontend PR #2 at start | Open, unmerged, mergeable. Head 744a16f7d2ff6e580d7cc136918eaea9169ff0de |
| Main | 760ec761df058cdc78b6d801f10b82e0ecd0b886, initial scaffold |
| Public API | Approved v0.4.1. No new request or response shapes required |
| Real blockchain service | No pushed feature/zcash branch or running approved real service found. Local service reports simulation |

Backend PR #1 remains compatible with the frontend. Cookie sessions, JSON POSTs including empty objects, 204 logout, response envelopes, mandatory disclosure claims, 1–90 day grants, seven checks, simulation semantics and anchor timeouts were reviewed. The live React integration workflow passed against that backend commit.

The final combined application has not been tested from merged main because neither PR has been merged. `scripts/check-clean-main.mjs` executed and reported BLOCKED with exit 2 at the main SHA above. It is prepared to create a clean checkout after team-approved merging. No merge was performed.

## Prepared deliverables

- SCRIPT_SIMULATOR.md contains 235 spoken words. At 120 words per minute, narration is approximately 117.5 seconds, leaving time for interactions within the 145-second target.
- SCRIPT_TESTNET.md contains 244 spoken words in its main narration. At 120 words per minute, narration is approximately 122 seconds. Its separate broadcast variant requires wallet-owner authorization.
- RECORDING_RUNBOOK.md contains the exact click sequence, window switching, timing, privacy audit and distinct simulator/testnet procedures.
- scripts/demo-browser.mjs prepares three independent 1920 × 1080 browser contexts and authenticates the synthetic Clinic, Student and University accounts before recording.
- scripts/check-clean-main.mjs implements the precondition check and clean checkout/install/typecheck preparation for merged main.

Narration duration estimates are word-count calculations. A spoken timed rehearsal and review of the final exported video remain required.

## Frontend presentation review

Changes are limited to copy, recording readability and disclosure of existing form fields. The layout, API and product capabilities are retained.

- Replaced repeated promotional wording with concrete labels such as Sign in to MedSec and Verify credentials.
- Kept the existing navy/emerald visual system, spacing, component structure and status semantics.
- Increased verification detail text to 12 pixels and check labels/status text for recording readability.
- Kept Private clinical information collapsed by default in the issuance form. Existing fields still submit through the same schema. Invalid input opens that section for correction.
- Reviewed the default synthetic name, required disclosure wording, seven checks, authenticity/eligibility distinction, ambiguous registration messages and revocation explanation for consistency.

## Browser evidence at 1920 × 1080

Interactive Chrome was available through the browser connection, independently of the blocked standalone launcher.

- Set the viewport to exactly 1920 × 1080.
- Verified the university review dialog is centered, 720 pixels wide and bounded to 1032 pixels high.
- After one downward scroll, all seven check rows were visible together within the 1080-pixel viewport. Detail text computed to 12 pixels. No horizontal document overflow was observed.
- Reviewed the clinic issuance form. Public fields, collapsed clinical section and submit action fit in the viewport. The screenshot showed no private physician, diagnosis or clinical-note values.
- Successfully issued a fresh Aigerim Demo credential with the clinical section closed and submitted its commitment to the simulator. Submitted status and the simulation label appeared normally.
- Reviewed the final login text and restored the browser's original viewport after inspection.

An older credential returned INVALID with BLOCKCHAIN_ANCHOR=FAIL because the in-memory simulator had restarted and no longer held its transaction. The UI reported that failure honestly. This is an operational demonstration pitfall. The runbook now requires a fresh synthetic recording database or newly issued/anchored records and keeping the simulator running throughout the rehearsal. That old result is not presented as a successful simulator verification.

## Actual executions in this preparation

| Check | Passed | Failed | Skipped | Outcome |
| --- | --- | --- | --- | --- |
| Frontend Vitest with local MEDSEC_TEST_PASSWORD | 33 | 0 | 0 | The real-backend React workflow executed |
| Frontend typecheck | n/a | n/a | n/a | Exit 0 |
| Frontend production build | n/a | n/a | n/a | Exit 0 |
| Existing Playwright test runner | 0 | 2 | 1 | Both failures occurred at Chrome launch before workflow assertions. Real testnet case skipped |
| Three-context demo launcher | n/a | n/a | n/a | BLOCKED at Chrome launch. No independent contexts were left running |
| Clean-main gate | n/a | n/a | n/a | BLOCKED, exit 2, both PRs unmerged |
| Script syntax checks | n/a | n/a | n/a | Both .mjs scripts parse successfully |

Standalone headed and headless Chrome both encountered host sandbox restrictions, including SIGABRT and EPERM. No workaround disabled host security. The prepared three-context launcher must be run on a host that permits launching Chrome. Three ordinary tabs were not claimed to be independent sessions.

The earlier backend result remains 109 passed and 1 skipped on the same backend commit. The backend suite was not changed by this preparation. The current frontend integration exercises its real HTTP API against the simulator.

## Privacy and remaining blockers

The prepared procedure keeps login outside recording and leaves private clinical fields and private-data viewers closed. No passwords or service tokens are written into the demo files. Browser contexts do not export cookies, traces or storage state. The launcher neither issues credentials nor broadcasts transactions.

The final recording does not yet exist, so its frames have not been certified free of secrets. The runbook includes an explicit full-video review checklist. Real data, passwords, private notes, developer tools, .env files and unrelated windows must remain outside the capture.

Remaining blockers are team-approved PR merges followed by clean-main runtime acceptance, launching the three contexts and the existing Playwright workflows on a supported host, and access to an approved real-testnet service with an already confirmed synthetic credential. When that service and credential are provided, run the existing real-testnet.spec.ts opt-in scenario. It requires confirmed status, BLOCKCHAIN_ANCHOR=PASS and VALID and does not broadcast a new transaction.

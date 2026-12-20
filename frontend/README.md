# MedSec frontend

React and TypeScript workspace for issuing, sharing and verifying synthetic medical credentials. Built for Zcash Build Weekend Kazakhstan 2026, Category III.

## Run locally

Requires Node.js 22.13 or later and npm (aligned with backend engines). Final frontend QA used Node 24.14.1 for clean install, typecheck, build and tests, and Node 26.15.1 for the complete test suite. The declared minimum Node 22.13 has not been run here. First start the backend using `backend/README.md` on the backend branch. Set its allowed browser origin to `http://localhost:5173`.

```bash
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173. Vite forwards `/api` to http://localhost:3001. Use `localhost` in the browser so the backend's Origin allowlist matches. No frontend environment variables or secrets are required.

The account selector fills only a synthetic account email. Enter the password chosen by your team using `SEED_DEMO_PASSWORD` when seeding the backend. The interface contains no passwords. Additional accounts are available below the selector.

```bash
npm run typecheck
npm test
npm run build
```

## Integration base

The frontend branch starts from main. At final QA, main still contained the original scaffold and backend PR #1 was separate. Final integration uses Phase B1 `origin/feature/api` commit `2f2949aab01fe75e07faf158e6f47c59bde25a15` and API v0.4.1, in a separate local checkout. The earlier baseline was `d462dc2` with API v0.4. The frontend PR only changes `frontend/`. The team must land the backend through its own review process before running the combined main branch.

The implementation follows approved API contract v0.4.1 and was checked against backend routes and schemas. Actual unregistered anchors return `confirmations: null`, which the frontend supports. Health exposes reachability, mode and network, not synchronization progress. Verification history deliberately returns `verifiedClaims: null`. No endpoints or request fields have been added. v0.4.1 changes timeout and evidence semantics without changing API shapes. Anchor submission can take 60 seconds. The UI permits 75 seconds and treats an interrupted or failed server response conservatively as an unresolved outcome.

## Recording demonstration (maximum 150 seconds)

Use [demo/RECORDING_RUNBOOK.md](demo/RECORDING_RUNBOOK.md) for exact clicks, recording setup and the privacy audit. English narration is prepared separately in [demo/SCRIPT_SIMULATOR.md](demo/SCRIPT_SIMULATOR.md) and [demo/SCRIPT_TESTNET.md](demo/SCRIPT_TESTNET.md).

Prepare three independent cookie contexts before recording. With the existing synthetic seed password exported locally as MEDSEC_TEST_PASSWORD, run this launcher from frontend/.

```bash
node scripts/demo-browser.mjs
```

The launcher authenticates Clinic, Student and University in separate Playwright contexts at 1920 × 1080. It never logs passwords or cookies and does not issue credentials or broadcast transactions. Authentication happens before recording. If Chrome launch is blocked on your host, run it in a supported environment or prepare three genuinely separate browser profiles.

The live sequence covers issuance, commitment registration, disclosure preview, seven-day consent, seven verification checks, modified-copy rejection and access revocation. Keep the private clinical section closed. The prepared scripts target 145 seconds; verify actual delivery time in a rehearsal.

Use the real Zcash service for a confirmed testnet result. With the backend simulator, the interface displays exactly `SIMULATED — not on Zcash`, excludes explorer links, and renders `INDETERMINATE` in amber. With the service stopped, health reports disconnected and registration errors remain visible with a retry action. A known failed registration may be retried. A submitted or confirmed registration cannot be resubmitted. An unresolved submission disables further POST attempts, including after a dialog reopen or page reload. Check registration status first. If MedSec has no transaction, the wallet owner must check the service and wallet before explicitly enabling another submission under Wallet-owner recovery. This action does not broadcast anything.

## Structure and decisions

- `src/api.ts` owns credentialed fetch, JSON POST bodies, data envelopes, 204 responses and API errors. Authenticated 401 responses expire the UI session.
- `src/auth.tsx` restores the cookie session and keeps the current user in memory.
- `src/hooks.ts` provides cancellable screen resources and duplicate-operation guards.
- `src/pages/Credentials.tsx` contains clinic issuance, role-scoped credential lists, private details, anchoring and credential revocation.
- `src/pages/Sharing.tsx` implements consent, mandatory claims, disclosure preview and access revocation.
- `src/pages/University.tsx` uses backend presentations verbatim, displays all returned checks and runs the modified-copy demonstration.
- `src/components/ui.tsx` provides shared status, network, dialog and verification components.

React Router isolates role-specific routes. Session changes unmount sensitive screens. Requests are aborted on screen changes; stale results are ignored. Medical records are held only in memory and are never persisted in localStorage. sessionStorage contains only UUID-based unresolved-registration markers and no claim values, notes or credentials. The university code never calls the private medical endpoint. Requests are not logged. Dialogs use the native modal element for focus trapping and Escape handling. Reduced motion and keyboard focus are supported.

## Interpretation and limitations

Document authenticity and medical fitness are displayed separately. `VALID` means the seven authenticity checks passed; a valid credential may state that the holder is not fit for study. Only backend results determine validity. Simulated or unavailable checks remain indeterminate when no other check fails.

Access revocation prevents subsequent MedSec access and verification. It cannot erase previously received copies. Open university presentations recheck session identity and active grants every five seconds. A failed reconfirmation clears the presentation and current result. A 15-second freshness watchdog bounds stale display if requests hang. Offline events clear the data immediately. Recovery fetches the presentation again after authorization checks. Confirmed revoked or expired access is terminal for the open review. Every protected operation is still authorized by the backend. Individual live verification results clear after 30 seconds and before re-verification. History entries remain explicitly historical and contain no claim values. Expiry timers rearm at the browser timer limit, including for 90-day grants. A signed credential proves an issuer's statement, not medical truth or legal admissibility. Real institutional integrations and real patient records are outside this synthetic prototype.

The frontend relies on the backend and blockchain service for verification, authentication and truthful network reporting. It is a hackathon prototype and has not undergone a production security assessment. Real testnet confirmation requires the separate blockchain team's integration.

## Attribution

Frontend code, styling and tests were created with OpenAI Codex under the team's direction. The team should review and understand the implementation before presenting it. Dependencies include React, React Router, Vite, TypeScript, Tailwind CSS, Lucide, Vitest, Testing Library and Playwright under their respective licenses. No patient data, photographs or external analytics are included.

## Automated integration checks

`npm test` runs transport, disclosure, verification and network-status tests. The real-backend UI integration test is opt-in. With the backend and its simulator running against a disposable synthetic database, provide its seed password only in your shell environment.

```bash
# Set MEDSEC_TEST_PASSWORD in your local shell to the seeded password.
# Never commit it or put it in a VITE_ variable.
npm test
npm run test:e2e
```

The DOM integration test drives React through all roles and uses real backend responses with the simulator. Playwright tests exercise Chrome desktop and mobile against http://localhost:5173. Chrome must be installed. Tests create synthetic credentials and grants, so use an isolated demo database. Without MEDSEC_TEST_PASSWORD, integration and browser workflow tests are skipped. The privacy assertion reads the existing jsdom instance’s browser-window storage, since Vitest aliases global window and document.defaultView to Node globals on Node >= 25. It asserts that this window owns the rendered document and its localStorage remains empty; no experimental storage flags are required.

### Verification during final integration QA

- Clean `npm ci`, TypeScript and production Vite build passed.
- Frontend tests: 41 passed, 0 failed, 0 skipped on both Node 24.14.1 and Node 26.15.1, with MEDSEC_TEST_PASSWORD configured. The real-backend React workflow executed successfully in both runs. No experimental Node flags were used.
- Historical backend suite: 109 passed, 0 failed, 1 explicitly skipped real-Zcash test on `9c5bd7a`. Phase B1 `2f2949a` changes documentation and the local Origin example, not backend implementation or API shapes. This frontend review tested the live Phase B1 backend; it did not rerun the backend-owned suite.
- React DOM integration completed issuance, simulated anchoring, selective sharing, backend verification, modified-copy failure, revocation and a 403 presentation fetch after revocation.
- Interactive Chrome walkthrough confirmed issuance, private details, sharing, all seven checks, INDETERMINATE in simulation, DISCLOSURE_INTEGRITY failure for a changed claim, access revocation and audit history.
- Desktop modal centering, muted text contrast and mobile navigation were reviewed. Mobile layout and dialogs were inspected at 390 × 844. No horizontal document overflow was observed. The browser console had no application errors during that walkthrough.
- Standalone Playwright execution was blocked by the host sandbox aborting Chrome at launch. The latest run recorded 0 passed, 2 failed Chrome launches and 1 explicitly skipped real-testnet case. The backend reviewer previously passed the desktop workflow on a Chrome-capable host; the fixed mobile helper still needs a final browser rerun there.
- Real Zcash testnet registration has not been tested because the inspected backend base contains only the development simulator and the blockchain team's implementation is separate.


## Final QA and real testnet browser scenario

The integration readiness report is [INTEGRATION_READINESS.md](INTEGRATION_READINESS.md). It records the backend commit, test counts, browser evidence and remaining dependencies.

The simulator-based browser workflow remains in `test/e2e/workflow.spec.ts`. The separate `real-testnet.spec.ts` scenario is explicitly opt-in and uses a synthetic credential already confirmed on testnet. It never calls the anchor POST endpoint and asserts that no broadcast request occurs. The wallet owner must authorize the original testnet registration separately. Use an active credential owned by `student@medsec.demo` and issued by the demo clinic.

```bash
# Export MEDSEC_TEST_PASSWORD locally first. It is the existing seed password.
MEDSEC_REAL_TESTNET=1 MEDSEC_REAL_CREDENTIAL_ID=<already-confirmed-synthetic-credential-uuid> npm run test:e2e -- real-testnet.spec.ts
```

The scenario requires `confirmed`, `zcash-testnet`, `testnet`, at least one confirmation, all seven checks, `BLOCKCHAIN_ANCHOR: PASS` and `VALID`. An explorer link alone is insufficient evidence of a shielded memo commitment.

If file watching is unavailable in a sandbox, restart Vite before checking the final build or set `CHOKIDAR_USEPOLLING=true` locally. No repository configuration change is needed.


## Clean merged-main verification

Backend PR #1 and frontend PR #2 require team approval and merging before final clean-main runtime acceptance. Run this gate from the repository root.

```bash
node frontend/scripts/check-clean-main.mjs
```

It fetches main and reports BLOCKED while both components are absent. Once they are present, it creates a fresh checkout, installs locked dependencies and checks TypeScript. Runtime integration tests require starting an isolated backend, simulator and frontend from that checkout. The script prints this remaining requirement explicitly.

Current demonstration preparation results are recorded in [demo/DEMO_READINESS.md](demo/DEMO_READINESS.md).

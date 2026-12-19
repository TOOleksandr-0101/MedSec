# MedSec frontend

React and TypeScript workspace for issuing, sharing and verifying synthetic medical credentials. Built for Zcash Build Weekend Kazakhstan 2026, Category III.

## Run locally

Requires Node.js 22.13 or later and npm. First start the backend using `backend/README.md` on the backend branch. Set its allowed browser origin to `http://localhost:5173`.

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

The frontend branch starts from main. During implementation, main contained only the original scaffold. Backend PR #1 had not landed in main. Backend integration uses `origin/feature/api` at `d462dc2`, in a separate local checkout. The frontend PR only changes `frontend/`. The team must land the backend through its own review process before running the combined main branch.

The implementation follows approved API contract v0.4 and was checked against backend routes and schemas. Actual unregistered anchors return `confirmations: null`, which the frontend supports. Health exposes reachability, mode and network, not synchronization progress. Verification history deliberately returns `verifiedClaims: null`. No endpoints or request fields have been added.

## Three-minute demonstration

1. Sign in as Clinic. Issue a synthetic credential to `student@medsec.demo`. Open it and select Register commitment. Keep the details open while the anchor is pending. The status refreshes approximately every five seconds.
2. Sign out and sign in as Student. Open private notes if desired, then choose Share access. Name and fitness are mandatory. Select a university, optional claims and a duration of 1–90 days. Review both disclosure preview columns before submitting.
3. Sign in as University. Review the shared credential and select Verify credential. Inspect every check returned by the backend. Select Test modified credential to flip the fitness claim in an independent local copy while preserving the signature and signed digests. The real backend returns the result.
4. Sign in as Student and revoke access under Access permissions. Sign back in as University. The active list no longer contains the grant. An already open review observes revocation during its next access refresh or verification request.

Use the real Zcash service for a confirmed testnet result. With the backend simulator, the interface displays exactly `SIMULATED — not on Zcash`, excludes explorer links, and renders `INDETERMINATE` in amber. With the service stopped, health reports disconnected and registration errors remain visible with a retry action. A failed registration may be retried; a submitted or confirmed registration cannot be resubmitted.

## Structure and decisions

- `src/api.ts` owns credentialed fetch, JSON POST bodies, data envelopes, 204 responses and API errors. Authenticated 401 responses expire the UI session.
- `src/auth.tsx` restores the cookie session and keeps the current user in memory.
- `src/hooks.ts` provides cancellable screen resources and duplicate-operation guards.
- `src/pages/Credentials.tsx` contains clinic issuance, role-scoped credential lists, private details, anchoring and credential revocation.
- `src/pages/Sharing.tsx` implements consent, mandatory claims, disclosure preview and access revocation.
- `src/pages/University.tsx` uses backend presentations verbatim, displays all returned checks and runs the modified-copy demonstration.
- `src/components/ui.tsx` provides shared status, network, dialog and verification components.

React Router isolates role-specific routes. Session changes unmount sensitive screens. Requests are aborted on screen changes; stale results are ignored. Medical records are held only in memory and are never persisted in localStorage. The university code never calls the private medical endpoint. Requests are not logged. Dialogs use the native modal element for focus trapping and Escape handling. Reduced motion and keyboard focus are supported.

## Interpretation and limitations

Document authenticity and medical fitness are displayed separately. `VALID` means the seven authenticity checks passed; a valid credential may state that the holder is not fit for study. Only backend results determine validity. Simulated or unavailable checks remain indeterminate when no other check fails.

Access revocation prevents subsequent MedSec access and verification. It cannot erase previously received copies. Access views refresh every five seconds; every protected operation is still authorized by the backend. A signed credential proves an issuer's statement, not medical truth or legal admissibility. Real institutional integrations and real patient records are outside this synthetic prototype.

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

The DOM integration test drives React through all roles and uses real backend responses with the simulator. Playwright tests exercise Chrome desktop and mobile against http://localhost:5173. Chrome must be installed. Tests create synthetic credentials and grants, so use an isolated demo database. Without MEDSEC_TEST_PASSWORD, integration and browser workflow tests are skipped.

### Verification during implementation

- TypeScript and production Vite build passed.
- Backend suite passed all 104 tests on the inspected backend commit.
- React DOM integration completed issuance, simulated anchoring, selective sharing, backend verification, modified-copy failure, revocation and a 403 presentation fetch after revocation.
- Interactive Chrome walkthrough confirmed issuance, private details, sharing, all seven checks, INDETERMINATE in simulation, DISCLOSURE_INTEGRITY failure for a changed claim, access revocation and audit history.
- Mobile navigation and layout were inspected at 390 × 844. No horizontal document overflow was observed. The browser console had no application errors during that walkthrough.
- Standalone Playwright execution was blocked by the host sandbox aborting Chrome at launch. Browser tests are supplied but that runner has not completed on this host.
- Real Zcash testnet registration has not been tested because the inspected backend base contains only the development simulator and the blockchain team's implementation is separate.

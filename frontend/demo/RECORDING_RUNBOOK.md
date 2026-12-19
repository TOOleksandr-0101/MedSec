# MedSec screen recording runbook

Target capture 1920 × 1080. Maximum narration 150 seconds. Scripts target 145 seconds. Synthetic data only.

## Integration gate

Review and merge decisions belong to the team. Before the final rehearsal, run `node frontend/scripts/check-clean-main.mjs`. It checks remote main and prepares a fresh checkout only when both component lockfiles exist. Complete the backend and frontend setup in that checkout. Record its full commit SHA.

The required clean-main runtime validation remains pending while PR #1 or #2 is unmerged. A successful test against separate reviewed branches is recorded as pre-merge evidence.

## Three independent sessions

Start the backend, simulator or approved real service, and Vite. Export `MEDSEC_TEST_PASSWORD` locally using the existing synthetic seed password. Authenticate before starting the recorder.

```bash
cd frontend
node scripts/demo-browser.mjs
```

Use exactly `http://localhost:5173` for all sessions, matching the dev command, Vite config and default backend Origin allowlist. The launcher checks both role and account email through auth/me after login.

The launcher creates three independent Playwright browser contexts, each with a 1920 × 1080 viewport. Each context has its own cookie jar. It signs in Clinic, Student and University, confirms each role through auth/me and leaves the three windows available until Enter is pressed in the terminal. It never prints passwords, cookies or user objects. It neither issues credentials nor broadcasts transactions. No video or trace is started by the launcher.

Three normal tabs in a single profile share the same session cookie. For manual operation, use three genuinely separate browser profiles. Several incognito windows in one profile can also share a cookie jar. Confirm the workspace role in every window immediately before recording.

If the host blocks Chrome launch, run this launcher on a Chrome-capable teammate's machine. Use the existing synthetic password locally there. Do not paste it into shared chat or a recording.

## Recording setup

1. Use a clean synthetic demonstration database separate from the automated-test database. Follow backend README setup with a dedicated DATABASE_PATH and matching encryption key. Preserve the key when reusing that database.
2. Use the synthetic student Aigerim Demo and student@medsec.demo, with the existing demo clinic and Demo Technical University. Use an upcoming expiry date within the backend limit. Leave diagnoses and clinical notes empty in the live-issued demonstration credential. Private physician information remains inside the collapsed clinical section.
3. Close developer tools, terminals, password managers, notifications and unrelated tabs before recording. Capture only the prepared application windows. Sign-in must already be complete. Leave the private clinical section closed throughout the recording.
4. Set the capture output to 1920 × 1080. Use browser zoom 100% initially. If the recorded preview scales the check details too small, use 125% browser zoom and rehearse the check-list scroll again. Keep the cursor still while each result is being narrated.
5. Check the mode badge. Use SCRIPT_SIMULATOR.md for simulation and SCRIPT_TESTNET.md only after real acceptance passes.
6. Do a timed rehearsal. Count narration and switching time together. The final result panel clears after 30 seconds, so show and narrate its checks before the next stage.

## Exact interactions for the simulator

| Time | Window | User interaction and visible evidence |
| --- | --- | --- |
| 0:00–0:18 | Clinic | Start on Medical credentials. Identify the synthetic workspace and explain the problem. |
| 0:18–0:30 | Clinic | Click Issue credential. Confirm student@medsec.demo and Aigerim Demo. Leave all private clinical fields collapsed. Click the dialog's Issue credential button. |
| 0:30–0:45 | Clinic | Open the newly issued card using View credential. Click Register commitment once. Keep SIMULATED — not on Zcash visible. Wait for submitted to become confirmed in the simulator. Close the dialog. |
| 0:45–1:05 | Student | Switch to the independent Student window. Click Refresh, then Share access on the new credential. Select Demo Technical University. Keep only required Full name and Fitness for study selected. Point to What you are sharing and What stays private. |
| 1:05–1:15 | Student | Set duration to 7 days. Click Grant access. Open Access permissions and leave that window ready for revocation. |
| 1:15–1:38 | University | Switch to University. Click Refresh. Open Review & verify on the new grant. Click Verify credential. Show INDETERMINATE and scroll the dialog until all seven check rows are visible. |
| 1:38–1:48 | University | Point to BLOCKCHAIN ANCHOR=SIMULATED. Explain the overall indeterminate result. Keep it distinct from Fit for study. |
| 1:48–2:06 | University | Scroll to Test modified credential and click it. Show INVALID and DISCLOSURE INTEGRITY=FAIL. Leave this review open. |
| 2:06–2:17 | Student | Switch to Access permissions. Click Revoke access on the same grant, then Confirm revocation. |
| 2:17–2:25 | University | Switch back to the still-open review. Within the next five-second authorization refresh, show Access is no longer available. The disclosed values are cleared. |

The simulator stores transactions in memory. Restarting it invalidates evidence for older anchors. Issue and register a fresh credential after a restart, and keep the simulator running for the full rehearsal.

The default student name can appear on multiple credentials. Before recording, use a fresh synthetic demo database or identify the correct credential ID locally. Never revoke or share an unrelated record to make the demo fit.

## Real testnet procedure

1. Wait for the blockchain team to supply the approved service and confirm that its mode is zcash-testnet.
2. Obtain wallet-owner authorization for any broadcast and prepare one active synthetic credential owned by the demo student and issued by the demo clinic. Wait for its real confirmation. Keep its credential ID locally.
3. Run the existing acceptance scenario before recording.

```bash
# MEDSEC_TEST_PASSWORD is already exported locally.
MEDSEC_REAL_TESTNET=1 MEDSEC_REAL_CREDENTIAL_ID=<confirmed-synthetic-credential-uuid> npm run test:e2e -- real-testnet.spec.ts
```

4. Require confirmed/testnet/zcash-testnet, at least one confirmation, BLOCKCHAIN_ANCHOR=PASS and VALID. The scenario uses an already confirmed credential and never calls the anchor POST endpoint.
5. Use SCRIPT_TESTNET.md. Show the already confirmed credential's actual TXID and confirmation count. Explain that it was confirmed before recording. A new live-issued certificate can remain pending. Keep those two records clearly distinguished.
6. A new broadcast during recording requires wallet-owner authorization. If construction or confirmation is slow, keep its pending status honest and switch to the earlier confirmed credential. Never retry a timed-out POST blindly.
7. If acceptance fails or the service is simulated, use the simulator script and report the real testnet blocker.

## Privacy audit before release

Review the entire exported video at normal speed and pause on every form and window switch.

- Sign-in, passwords, browser password suggestions, cookies, network headers, developer tools and terminals are outside the recording.
- Real people, records and credentials are absent. Aigerim Demo is synthetic.
- The clinic's Private clinical information section and View private details action remain closed.
- University receives only the two selected public claims. Dates of birth, diagnosis values, clinical notes and physician identifiers are absent from its view.
- Private keys, seed phrases, service tokens, GitHub tokens and .env files are absent from every frame.
- A testnet TXID or credential commitment may be shown. An explorer page alone does not prove the shielded commitment.
- The simulation label or real-testnet label matches the service actually used.
- No copied historical result is presented as a current verification.
- Confirm total duration is at most 150 seconds for this prepared demonstration.

The final exported video must be reviewed separately. A prepared script and an inspected browser screen cannot certify every frame of a recording that has not yet been produced.

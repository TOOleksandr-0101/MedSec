# MedSec — Integration Readiness Report (Phase D1: final release preparation)

**Date:** 2026-12-20, 22:08–22:50 Astana (UTC+5). **Deadline:** 2026-12-20 23:59 Astana (18:59 UTC).

**Tested commits** (disposable local merge `aee8fc8`, never pushed):

| Branch | PR | Commit |
|---|---|---|
| `feature/api` | #1 | `2f2949aab01fe75e07faf158e6f47c59bde25a15` |
| `feature/ui` | #2 | `91d71aab0e788937dc81e6828566572015da3027` |
| `feature/zcash` | #3 | `c7ac43c6993caaaa84d3bc89dc75b747a7164916` (contains `2f2949a`) |

The D1 commit on `feature/api` changes documentation only; no backend code changed in D1.

**Evidence classes:**
- **VERIFIED**: executed or checked directly in this phase;
- **DOCUMENTED BY TEAM**: from another developer's evidence document, which was inspected;
- **BLOCKED**: a required dependency or environment is unavailable;
- **NOT TESTED**: not independently executed.

**Execution outcomes:** PASS / FAIL / SKIPPED / NOT RUN.

> The internal estimates in §8 are **not** official judging scores. The final merged `main` does not exist yet and has **not** been tested.

## 1. Repository state

| Item | Value |
|---|---|
| `main` | `760ec76`, skeleton only |
| PR #1 `feature/api` → `main` | open, mergeable `clean`, no reviews |
| PR #2 `feature/ui` → `main` | open, `clean`; QA comment review posted in B1 (`COMMENTED`) |
| PR #3 `feature/zcash` → **`feature/api`** | open, `clean`, `APPROVED` by `TOOleksandr-0101`. Contains all of `feature/api` up to `2f2949a` plus 6 commits touching only `blockchain/` (23 files) |
| `feature/ui` history | rewritten by its owner after B1: `744a16f` is no longer an ancestor. Based on `main`; touches only `frontend/` (40 files) |
| Conflicts | none: `zcash` + `ui` merge cleanly. The three PRs touch disjoint directories; root files (`README.md`, `docs/`, `.gitignore`) change only on `feature/api` |
| Repository | public; `delete_branch_on_merge = false` |

## 2. Merge order (based on the actual history)

1. **PR #1 → `main`** with **"Create a merge commit"**.
   - Do **not** squash or rebase. PR #3 contains the original `feature/api` commits; after a squash they would not be in `main`, so PR #3 would show all 56 backend files again and could conflict.
2. **Retarget PR #3 to `main`** (team lead: Edit → base `main`).
   - Because the repository does not delete merged branches, GitHub will **not** retarget it automatically.
   - After step 1, PR #3's diff vs `main` is exactly the 23 `blockchain/` files (verified with `git diff origin/main...origin/feature/zcash` minus the backend part).
   - Then merge PR #3 with a merge commit.
3. **PR #2 → `main`** (merge commit). It is independent of #1 and #3, apart from runtime dependency on the API.
4. On the final `main`:
   - re-run the §3 commands;
   - record the **full 40-character** SHA for the submission form.

Every merge needs the team lead's decision. Nothing was merged or rebased by QA.

## 3. Automated results (VERIFIED, combined `aee8fc8`, Node 26.13, macOS)

Environment:
- disposable clone in `/tmp`;
- fresh SQLite DB, issuer keys and random secrets;
- simulator on `:4000`, backend `:3001`, Vite `:5173`, all free on this machine.

The persistent demo runs on the team's prepared Mac and was not touched (§6).

| Suite | Command | PASS | FAIL | SKIPPED |
|---|---|---:|---:|---:|
| Backend typecheck | `npm run typecheck` | ✓ | — | — |
| Backend unit + HTTP integration | `npm test` | 109 | 0 | 1 (genuine Zcash e2e, opt-in) |
| Backend dependencies | `npm audit` | 0 vulnerabilities | | |
| Blockchain offline | `node --test *.test.mjs` | 20 | 0 | 0 |
| Frontend typecheck / build / audit | `npm run typecheck`, `npm run build`, `npm audit` | ✓ / ✓ / 0 vulnerabilities | | |
| Frontend (no backend) | `npm test` | 40 | 0 | 1 (DOM integration needs a password) |
| Frontend (live simulator stack) | `MEDSEC_TEST_PASSWORD=… npm test` | 41 | 0 | 0 (now passes on Node 26 without a flag) |
| Playwright (Chrome) | `npx playwright test` | 2 | 0 | 1 (`real-testnet.spec.ts`, opt-in) |
| Browser network privacy capture (QA-only spec, not committed) | Playwright | 1 | 0 | 0: no private data in 27 API responses outside the holder's own `/private` view; no readable session cookie; empty `localStorage` |
| Private marker in backend, simulator and Vite logs | grep | 0 hits | | |

**NOT RUN by QA:**
- `npm run test:zcash`: it broadcasts and spends funds; forbidden in D1;
- `real-testnet.spec.ts`: needs the prepared demo environment;
- the `blockchain/light` build;
- the backend suite on exactly Node 22.13.

**B1 findings, now resolved on `feature/ui` `91d71aa` (VERIFIED by the runs above):**
- M1: the mobile Playwright scenario passes;
- M2: the dev server binds `localhost`;
- L1: the DOM test passes on Node 26;
- L2: `engines` added.

## 4. Genuine Zcash evidence

Source: `blockchain/TESTNET_EVIDENCE.md` at `c7ac43c`.

| Item | Class | Result |
|---|---|---|
| B2 acceptance tx `0bee8b1b…cef93` | DOCUMENTED BY TEAM | `test:zcash` 1/1 passed with backend `2f2949a`: memo `MEDSEC1:<commitment>` read back and matched; `VALID` with `BLOCKCHAIN_ANCHOR: PASS`; tamper and revoked grant → `INVALID`. Runner total 93.76 s; submit and confirmation latency not retained |
| Persistent demo tx `9184a744…0673` | DOCUMENTED BY TEAM | Submit → 202 in 2.496 s. First confirmation observed 41.806 s after 202 (includes restart, sync and 5 s polling). After a backend restart: `VALID`, 7 × PASS. Chrome `real-testnet.spec.ts` passed (frontend `91d71aa`), zero anchor POSTs |
| D1 read-only re-check by the blockchain developer | DOCUMENTED BY TEAM | One lightwalletd server, tip 4766476: 699 and 641 confirmations; both memos matched the durable registrations. Preflight passed on Node 22.22 |
| Public inclusion of both txids | **VERIFIED** (read-only public testnet explorer, 2026-12-20) | found at blocks 4765778 and 4765836; type "Shielded", tx version 6. An explorer cannot show memo contents |
| Memo = commitment | DOCUMENTED BY TEAM | not independently re-decrypted (that requires the wallet) |
| Backend ↔ service contract compatibility | VERIFIED (code) + DOCUMENTED BY TEAM (live) | The service implements §5 (`/health`, `/anchors`, `/anchors/:txid`, token, `zcash-testnet`). Idempotent replay with a saved txid matches the backend's `202` handling; an ambiguous outcome → `503`, which the backend treats as "may have been broadcast" |

The B1 coordination request (idempotent `POST /anchors`) is **resolved**:
- the service persists a reservation before sending, returns the saved txid on replay, and blocks re-sending without an operation ID;
- it starts read-only unless a one-time approval ID is set.

## 5. Defensive review (D1)

Every item requested for D1 already has regression coverage. It was reviewed against `test/*.test.ts` (B1/Phase A suites) and is summarized in `QA.md` §3:
- issuance and issuer authorization;
- student ownership;
- university authorization;
- mandatory and optional claims;
- grant and credential expiry and revocation;
- invalid signature;
- modified claim;
- pending, wrong, unavailable, malformed and simulated blockchain responses, plus mode switch;
- ambiguous timeout, duplicate anchoring, concurrent revocation;
- persistence after restart (manual, Phase A) and session expiry.

The invariants were confirmed by tests and live runs (VERIFIED). None of the following yields `VALID`:
- blockchain unavailable;
- simulation;
- a pending confirmation;
- a wrong commitment or txid;
- revoked or expired access;
- an invalid signature;
- a modified claim.

**No new defect was found. No code was changed in D1.** Tracked-file scan: no `.env`, keys, wallet files or databases; only `.env.example`.

## 6. Demonstration environment protection

- The persistent demo database, issuer keys, wallet profile and services live on the team's prepared Mac (`~/Library/Application Support/MedSec-*`). They are **absent from this machine** (checked).
- No services were listening on 3001, 4000 or 5173 before testing.
- The developer's local `backend/data/medsec.sqlite` was not touched. All runs used `/tmp/medsec-d1`.
- Not executed: `npm run test:zcash`, anchor POSTs against a real service, `db:init` on any non-temporary database, wallet commands.

## 7. Acceptance criteria (`QA.md` §7)

| # | Criterion | Tested SHA | Class / outcome | Evidence | Remaining limitation / action |
|---|---|---|---|---|---|
| 1 | Backend tests, typecheck, audit | `2f2949a` (in `aee8fc8`) | VERIFIED / PASS | §3 | Node 22.13 exactly: NOT RUN (owner) |
| 2 | Clean install + health 200 | `aee8fc8` | VERIFIED / PASS | fresh clone, `npm ci`, health via Vite | — |
| 3 | Vite proxy + login cookie | `aee8fc8` | VERIFIED / PASS | Playwright, curl | — |
| 4 | Three role flows in the UI | `aee8fc8` (simulator) · `91d71aa`+`2f2949a` (testnet) | VERIFIED / PASS (simulator) + DOCUMENTED BY TEAM (testnet Chrome) | §3, §4 | re-run on final `main` |
| 5 | UI renders `VALID`/`INVALID`/`INDETERMINATE` + simulation label | same | VERIFIED (INVALID, INDETERMINATE, label) + DOCUMENTED BY TEAM (live `VALID` in Chrome) | §3, §4 | — |
| 6 | Blockchain service implements §5 | `c7ac43c` | VERIFIED (code, 20 offline tests) + DOCUMENTED BY TEAM (live) | §4 | D1 service checks not yet deployed on the demo Mac (team doc) |
| 7 | `npm run test:zcash` passes | `2f2949a` + `11e193c` | DOCUMENTED BY TEAM / PASS | TESTNET_EVIDENCE B2 | not re-run (spends funds) |
| 8 | Measured latency below timeouts | persistent run | DOCUMENTED BY TEAM / PASS | 2.5 s submit (< 60 s); reads within 5 s | B2 latency lines not retained |
| 9 | Full browser demo with genuine Zcash | `91d71aa` + `2f2949a` + `11e193c` | DOCUMENTED BY TEAM / PASS | Chrome `real-testnet.spec.ts`; `VALID` 7 × PASS | final video PENDING |
| 10 | Browser network privacy checks | `aee8fc8` | VERIFIED / PASS (simulator) | §3 | not repeated on testnet: NOT TESTED |
| 11 | Final submission audit | — | NOT RUN | — | needs final `main` SHA, names, license, video (§9) |

## 8. Judging readiness (internal, evidence-based, not official scores)

| Category | Evidence | Strengths | Limitations / risks | Estimate (0–5) |
|---|---|---|---|---|
| **Functionality (30%)** | §3, §4 | Complete 3-role UI; all tests green on the combined code; genuine `VALID` in Chrome (team) | Final `main` untested; demo depends on one prepared machine | **4** |
| **Use of Zcash (25%)** | §4 | Two genuine shielded testnet transactions; memo read-back and comparison; durable anti-duplicate reservations; read-only mode; inclusion publicly checkable | One lightwalletd source; memo match is team-documented; trust in the service | **4** |
| **Usefulness & Creativity (20%)** | `docs/PRODUCT.md` | Real admission use case; field-level, time-limited, revocable consent; shielded commitment avoids public hash targets | No user validation; not ZK | **4** |
| **Privacy & Security (15%)** | §3, §5, B1 report | Server-side authorization and ownership; Ed25519, salted digests, AES-GCM; network capture clean; adversarial review | Keys on disk, no rotation; central trust; metadata | **4** |
| **Code & Documentation (10%)** | README, `docs/api.md`, QA, DEFENSE, DEMO, PRODUCT | 170+ automated tests across 3 parts; contract; reproducible simulator setup; honest evidence labels | Team names and license missing (README requirement), unresolved | **4** (3 if names/license stay missing) |

## 9. Final submission checklist

Owners: **TL** = team lead, **BE** = backend, **FE** = frontend, **BC** = blockchain. Unverified items are not marked complete.

| Area | Item | Status | Owner |
|---|---|---|---|
| Repository | URL `https://github.com/TOOleksandr-0101/MedSec`, public | ✅ VERIFIED | — |
| | PRs approved: #1 none, #2 comment only, #3 approved | ⏳ | TL |
| | Merge order of §2 (merge commits; retarget #3) | ⏳ | TL |
| | Final `main` full 40-char SHA | ⏳ | TL |
| | No unresolved conflicts | ✅ VERIFIED (branches) | — |
| | Human Git author on new commits | ✅ (BE commits use the configured human author) | all |
| | No secrets, private keys, wallet credentials, viewing keys, persistent DBs in tracked files | ✅ VERIFIED (tracked-file scan of `aee8fc8`); repeat on final `main` | BE |
| | No real patient information | ✅ synthetic only | — |
| Documentation | README (template sections, diagrams, 7 checks, visibility table, evidence, tests, limitations) | ✅ | BE |
| | `docs/PRODUCT.md`, `docs/api.md`, install + simulator + genuine setup | ✅ | BE |
| | Team member names in README | ❌ **PENDING** | TL |
| | License decision (official README checklist includes it) | ❌ **PENDING** | TL |
| | AI disclosure: blockchain part | ❌ **PENDING** | BC |
| | Dependency attribution | ✅ | BE |
| Functionality | Backend/frontend/blockchain tests, typecheck, build | ✅ VERIFIED on combined branches; ⏳ on final `main` | BE |
| | Clinic / student / university workflows, selective disclosure, tamper, revocation | ✅ VERIFIED (simulator) | — |
| | Genuine Zcash verification, persistent demo credential | ✅ DOCUMENTED BY TEAM; preflight before recording | BC |
| | Safe blockchain failure handling | ✅ VERIFIED (tests) | — |
| Submission | Official requirements reviewed (hackmd guide, submit page, README template) | ✅ | BE |
| | Project description, category "Records & Verification" | ⏳ | TL |
| | Teammates' Luma emails, KZ phone, university | ⏳ | TL |
| | Video ≤ 3:00, posted in the Telegram submission topic, link accessible | ⏳ | TL / FE |
| | Form submitted with the full commit hash before 23:59 Astana; confirmation received | ⏳ | TL |

## 10. Remaining issues by severity

| Severity | Item | Blocks submission? |
|---|---|---|
| CRITICAL | PRs not merged; final `main` SHA not available | **Yes**: the form needs a commit from the default branch |
| HIGH | Team member names missing in README | Yes, per the official README checklist |
| HIGH | License not chosen | Yes, the README checklist has a license section (stating "not chosen" is honest but incomplete) |
| HIGH | Video not recorded | **Yes** |
| MEDIUM | Blockchain AI disclosure missing | Required by the AI rules ("disclose significant AI-generated code") |
| MEDIUM | Final `main` not re-tested | No, but strongly recommended |
| LOW | Node 22.13 exact run; alternative zcashd adapter not live-tested; one lightwalletd source | No: acceptable prototype limitations |

## Appendix: Phase B1 (2026-12-19)

Frontend `744a16f` + backend `9c5bd7a` were tested with the simulator. Results:
- backend 109/1 skipped; frontend 33 with a Node flag; Playwright 1 pass, 1 test-defect fail;
- `.env.example` origin fix;
- PR #2 review M1–L4 posted.

M1, M2, L1 and L2 were fixed on `feature/ui` before D1. Phase A details: earlier revisions of this file in Git history.

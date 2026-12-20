# MedSec | Zcash testnet evidence and browser handoff

## B2 acceptance on 2026-12-20

The operator used backend `2f2949a` and the local macOS arm64 light adapter
corresponding to blockchain `11e193c` (ZODL 8.2.1, NU8, Ironwood).
Frontend was outside this test. The wallet was synchronized and funded.
One approval enabled a shielded self-payment of 0.0001 TAZ plus a 0.0001 TAZ fee.
The operator verified authenticated health, injected the local service URL and
token privately and ran `ZCASH_POLL_INTERVAL_S=5 npm run test:zcash` from backend
once. The service reverted to read-only after the test.

| Evidence | Observed result |
| --- | --- |
| Transaction ID | `0bee8b1b1594de2d07fa63b90662dfc43ea58d4989048ba9019e814b8f8cef93` |
| Network and mode | testnet, zcash-testnet |
| Block and block timestamp | 4765778, 2026-12-20 12:00:16 UTC |
| Confirmations | 1 on initial read-back, 46 on later read at height 4765823 |
| Shielded memo | MEDSEC1 followed by a colon and the 64 lowercase hex characters of the issued commitment. The parsed value and txid matched. |
| Backend | BLOCKCHAIN_ANCHOR PASS, verdict VALID. Modified disclosure and revoked grant both returned INVALID. |
| Vitest | 1 file and 1 test passed. Runner total 93.76 s. Cached test file duration 93.32 s. |
| Submission latency and first confirmation observation | Unavailable separately. The retained output omitted both console timing lines. Block time and total runner duration cannot establish either measurement. |

The assertions in [the live test](../backend/test/e2e/zcash-real.test.ts) checked
the credential against the wallet read-back. A later authenticated GET on
the read-only service independently matched the registration record.
An explorer cannot show the shielded memo. Verification trusts the wallet
adapter and its chain data source. No repeat broadcast was used for evidence.

## Duplicate and timeout controls

With the wallet disconnected from the test fixtures, run from the repository root
```sh
node --test blockchain/service.test.mjs
(cd backend && node_modules/.bin/vitest run test/anchoring.test.ts test/blockchain-client.test.ts)
```
Both service tests and all 18 selected backend tests passed. Concurrent requests
and restart reused the stored txid. A separate local RPC fixture forced a 503
during polling after saving the operation ID. After restart two requests returned
202 with the same txid and one total mocked send. If the send response is lost
before saving an operation ID, the reservation blocks another send and returns
503. The light adapter can enter this state during broadcast. Stop and reconcile
with the owner. Never reset SQLite or issue a new approval to bypass a timeout.

## Persistent browser demo on the prepared Mac

[createTestContext](../backend/test/helpers.ts) uses SQLite in memory. Its issued
record disappeared at exit. A new synthetic document was issued via the clinic's
POST /api/credentials on backend 2f2949a with a separate on-disk SQLite database.
Its UUID and commitment were checked through the API and SQLite after restart.
Its registration is independent of B2. Never attach the old txid to it.

### Persistent registration verified on 2026-12-20

One separately authorized clinic POST /api/credentials/{id}/anchor returned
202 and saved the following transaction in persistent SQLite. The bridge
restarted read-only immediately after submission. The clinic polled GET
on the same path every 5 s once the bridge was back.

| Evidence | Observed result |
| --- | --- |
| Demo txid | `9184a74472f75d3df0f0f9c2ae0f3a9e574c6dc7fd315da32ade880e87a00673` |
| Mode and network | zcash-testnet, testnet |
| Request start | 12:23:12.986 UTC |
| Submission to HTTP 202 | 2.496 s including the local backend round trip |
| First observed confirmation | 12:23:57.288 UTC, block 4765836, 1 confirmation |
| Observed wait | 41.806 s after HTTP 202, 44.302 s from request start. Includes service restart, sync and polling. |
| After backend restart | Same credential, txid and confirmed record in SQLite. Read-only memo matched the stored commitment. University verification returned VALID with all seven checks PASS, including BLOCKCHAIN_ANCHOR. |
| Browser | Frontend 91d71aa, backend 2f2949a, adapter code 11e193c. Chrome real-testnet.spec.ts passed in 6.0 s total with zero anchor POSTs. |

These measurements belong to the persistent run only. Use the
[prepared Mac handoff](DEMO_HANDOFF.md) for startup and grant reuse.

## D1 read-only verification, 2026-12-20

**VERIFIED** at 17:00:59 UTC. The testnet.zec.rocks lightwalletd endpoint
reported chain "test" and tip 4766476. Both compact blocks contained the
respective full transaction IDs above in wire byte order and Ironwood
actions. Block hashes matched the local wallet's block records.
Confirmations are tip minus inclusion height plus one at that snapshot.

| Registration | Height | Confirmations | Private wallet check |
| --- | ---: | ---: | --- |
| B2, first txid above | 4765778 | 699 | Exact MEDSEC1 memo matched persistent registration |
| Persistent demo, second txid above | 4765836 | 641 | Exact MEDSEC1 memo matched persistent registration |

The inclusion check used one light server. It was not full-node validation.
Public inclusion does not disclose memo contents. Separately, the operator
read previously decrypted Ironwood notes from local SQLite in read-only mode,
restored zero padding, parsed the memo and compared it with the durable
registration for each txid. D1 did not request fresh decryption or publish
the commitments. The original B2 backend record was ephemeral.

At 17:06:47 UTC the [preflight](preflight.mjs) passed on Node 22.22.0.
Authenticated synced testnet health, backend and frontend proxy health,
open database ownership, the persistent canonical payload digest, confirmed
anchor, cached memo and active university grant were checked. The prepared
bridge remained in read-only startup mode with service code matching
11e193c. Health alone cannot attest to disabled signing. No D1 submission,
wallet reset, backend restart or demo data edits.

**VERIFIED offline** from blockchain with Node 22.22.0, using only fake RPC
and temporary SQLite. Baseline 2/2. Run `node --test *.test.mjs` for D1,
20 passed, zero failed or skipped. Six new cases initially accepted
conflicting mode/network or malformed block evidence. The service now
rejects these replies. Tests also cover simulated job results, authentication,
input boundaries, redaction, missing and mismatched memos, concurrent requests,
restart and timeouts before and after operation ID persistence.

A reservation persists before sending. Replays return a saved txid or poll
a saved operation. No operation ID means manual reconciliation. A 503
does not prove that nothing was sent. This protection assumes one intact
registry. Read-only startup prevents new sends. Avoid POSTs even for replays
because a saved job can still be polled and its result persisted.

**DOCUMENTED BY TEAM** includes the earlier backend verdicts, negative
cases, browser run and timings above. **NOT TESTED** in D1 includes live
submission, fresh wallet decrypt, browser verification, alternative zcashd,
and deployment of the new service checks. **BLOCKED** pending renewed
review and team lead merge coordination. The existing demo can proceed
independently on its prepared runtime.

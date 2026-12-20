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

These timings apply only to the persistent run. The browser reused an active
seven-day synthetic grant. Revoke it before a student sharing walkthrough
if a fresh grant is required. No new blockchain registration is needed.

The following assumes the prepared private profiles and installed dependencies.
Use three terminals. Keep all three processes alive while presenting. Skip a
start command if its process already owns that port. Do not run db:init, demo,
test:zcash, wallet init or a simulator on this profile.

1. In blockchain/light on this branch, use Node 22.13+ and the build from
   [the adapter instructions](light/README.md). Start the read-only bridge.
   The installed copy on the wallet Mac is equivalent. Run only one copy.

```sh
unset MEDSEC_TESTNET_APPROVAL
node bridge.mjs
```

2. In backend on the same Mac, use the existing private files. Leave the
   issuer keys, encryption key, database and wallet profile in place.

```sh
umask 077
W="$HOME/Library/Application Support/MedSec-Testnet"
D="$HOME/Library/Application Support/MedSec-Persistent-Demo"
node --env-file="$W/service.env" --env-file="$D/demo.env" --import tsx src/server.ts
```

3. In the separate frontend checkout at 91d71aa, run `npm run dev`. Open
   http://localhost:5173. The Vite proxy calls the backend on 3001, which calls
   the authenticated bridge on 127.0.0.1:4000. Check /api/health via Vite.
   A direct browser visit to /health without a service token should return 401.

For a new registration only, require separate owner approval. Stop the read-only
bridge, enable a single approval as described in light/README.md and verify sync.
Use the authenticated clinic POST /api/credentials/{id}/anchor once. Record time
to 202 and poll GET on the same path until confirmed. Restore the read-only bridge.
Check the memo against the credential, restart backend with the same files and
verify through the university with a student grant. After the demo revoke the
grant if appropriate. A later demo needs a fresh grant if revoked.

Only after confirmation, in a fourth terminal from frontend, run the existing
browser scenario. The UUID is local to the prepared demo database. The command
passes the test password privately to the child process without printing it.

```sh
D="$HOME/Library/Application Support/MedSec-Persistent-Demo"
node --env-file="$D/demo.env" --env-file="$D/credential.env" -e '
const {SEED_DEMO_PASSWORD, MEDSEC_REAL_CREDENTIAL_ID, PATH, HOME, TMPDIR} = process.env
if (!SEED_DEMO_PASSWORD || !MEDSEC_REAL_CREDENTIAL_ID) process.exit(1)
const result = require("node:child_process").spawnSync("npm",
  ["run","test:e2e","--","real-testnet.spec.ts"], {stdio:"inherit",
  env:{PATH,HOME,TMPDIR,MEDSEC_REAL_CREDENTIAL_ID,MEDSEC_REAL_TESTNET:"1",
  MEDSEC_TEST_PASSWORD:SEED_DEMO_PASSWORD}})
process.exit(result.status ?? 1)'
```

This scenario must verify all seven checks and make zero anchor POSTs.
Keep the UUID in the local handoff. Never publish private configuration,
keys, credentials, wallet files or browser traces.

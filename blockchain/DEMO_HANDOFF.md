# Reuse the confirmed demo on the prepared Mac

Use the existing synthetic credential from [the persistent run](TESTNET_EVIDENCE.md), block 4765836. The original in-memory B2 credential is gone. Keep the three existing processes alive. Skip startup when already running. Never take over an occupied port.

## First check, before recording

From `blockchain/` on feature/zcash with Node 22.22.0 on the approved Mac:

```sh
node --experimental-strip-types preflight.mjs
```

Expect PASS and a grant status. The script checks that the listeners on 4000 and 3001 have the expected registry and persistent demo database open, then checks authenticated bridge health and backend health directly and through Vite. It requires `zcash-testnet`, `testnet`, synced bridge and reachable API. It reads the private `MEDSEC_REAL_CREDENTIAL_ID` from the local credential profile. It checks expiry, revocation, confirmed txid, height, canonical payload hash, persistent commitment and previously decrypted wallet memo. All SQLite connections are read-only. Only health GETs are sent.

This is a local consistency check. It does not query the chain directly, prove the bridge is send-disabled, verify signatures, create grants or produce a new university verdict. Verify the operator's startup mode separately. For frontend automation the authorized operator can load `credential.env` privately into the local test process. Never paste the UUID into Git, chat or a public Vite variable. Select the existing synthetic credential in the student account by matching it privately before recording.

## Start only missing processes

Use separate clean terminals with the original profiles, installed dependencies and no inherited configuration overrides. These commands assume the prepared Mac, including the original installed bridge. They do not deploy a new version.

1. Wallet operator only, loopback 4000. Keep the terminal off camera. Verify the existing installation first.

```sh
set -eu
umask 077
cd "$HOME/Library/Application Support/MedSec-Testnet"
unset MEDSEC_TESTNET_APPROVAL ZCASH_APPROVAL_ID
for f in service.env anchors.sqlite wallet.sqlite birthday runtime/bridge.mjs runtime/wallet runtime/service.mjs
do
  test -s "$f" || exit 1
done
node runtime/bridge.mjs
```

Require `MedSec read-only` at startup. If it reports an approval, stop and contact the owner. Sending stays disabled while normal synchronization maintains local caches. Wait for sync. An unauthenticated GET to `http://127.0.0.1:4000/health` should return 401. Use preflight for authenticated checks.

2. From the prepared backend directory at `2f2949a`, loopback 3001. Have the operator confirm the original private profile still points to the existing demo database and issuer keys.

```sh
set -eu
umask 077
W="$HOME/Library/Application Support/MedSec-Testnet"
D="$HOME/Library/Application Support/MedSec-Persistent-Demo"
test -s "$D/demo.sqlite" && test -s "$D/credential.env" || exit 1
node --env-file="$W/service.env" --env-file="$D/demo.env" --import tsx src/server.ts
```

3. From the existing separate frontend checkout at `91d71aa` in `frontend/` run `npm run dev`. Use `http://localhost:5173`. Check `curl -fsS http://localhost:5173/api/health` privately and repeat preflight. Stop for simulation, unreachable service, wrong mode, wrong network or any failed check. A green API alone is insufficient.

## Presentation and recovery

- Reuse the active grant for Demo Technical University. Skip sharing if it is already active. If missing, pause and arrange authorized student sharing separately. Do not revoke or create grants during preflight.
- In an authorized walkthrough, use the university view to verify the existing grant. Look for confirmed testnet evidence with at least one confirmation, BLOCKCHAIN_ANCHOR PASS and VALID across all seven checks. Verification can update backend history. The browser test may create a grant. Neither belongs in a read-only preflight.
- If unavailable, check the original processes, internet, wallet sync and Vite proxy. Wait for sync and rerun preflight. If the database, grant, transaction or memo differs, stop and involve the backend and wallet owners. Keep reservations intact. Never substitute a simulator or manually attach a txid.
- Do not run `npm run db:init`, `npm run test:zcash`, transaction-producing demo scripts, `node sync.cjs init`, signing commands, anchor POSTs or wallet resets. Avoid anchor refresh GETs during preflight because they can update local state.
- Record only the synthetic UI. Hide login, names and identifying fields, UUIDs, URLs with IDs, grants, QR codes, private configuration, balances, keys, wallet files, tokens, network panels, traces, terminals and notifications. Use only the already published demo transaction evidence if showing a txid.

## Release and rollback

Keep the prepared bridge on service code `11e193c` until the backend reviewer
confirms the `c7ac43c` service diff and the release manager confirms the window,
disclosure and rollback plan. Record the reviewed SHA separately from any
documentation-only commits. Never switch during a presentation.

1. Run preflight and require the existing active grant. From the repository root
   verify the fallback with the following read-only checks. Require a successful
   comparison and exactly one listener belonging to the original bridge.
   Keep the original runtime intact. Stage only reviewed code in a separate
   private runtime with the same adapter dependencies and existing profile.
   Never copy or replace wallet data, registry, backend SQLite or keys.

   ```sh
   W="$HOME/Library/Application Support/MedSec-Testnet"
   git show 11e193c:blockchain/service.mjs | cmp - "$W/runtime/service.mjs"
   /usr/sbin/lsof -nP -iTCP:4000 -sTCP:LISTEN
   ```

2. After approval, pause UI requests. Stop only the identified bridge in its
   terminal with Ctrl-C. Confirm it exited, no sync worker remains and port
   4000 is free. If uncertain, stop the rollout. Leave backend and Vite running.
   Verify the staged service bytes against the reviewed commit with the same
   comparison. Start only that staged bridge with both approval variables unset
   and require the read-only banner. Never run the two bridges together.
3. Wait for sync, rerun preflight and check the existing confirmed txid via
   authenticated GET privately. Compare the returned memo commitment to the
   persistent credential. This lookup can refresh wallet caches. Coordinate one
   university Verify in the UI with the active grant. Verification can append
   backend history. Require seven PASS checks including BLOCKCHAIN_ANCHOR and
   VALID. Do not run the grant-creating fallback or initiate registration.
4. On regression, pause the demo and report the SHA, UTC time, failing check
   and sanitized error immediately. Stop the candidate as in step 2. Once fully
   stopped, use step 1 of **Start only missing processes** above to start the
   untouched original bridge. Verify its read-only banner, sync and preflight.
   Report the restored version and any remaining failure. If rollback fails,
   keep the demo paused and escalate without restoring or resetting databases.

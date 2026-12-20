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

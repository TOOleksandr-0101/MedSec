# MedSec B2 on macOS Apple Silicon

The light adapter uses the ZODL SDK 8.2.1 and testnet.zec.rocks over TLS.
The live B2 run confirmed a shielded self-transfer and verified the
MEDSEC1 memo. The backend returned VALID and BLOCKCHAIN_ANCHOR PASS.
See [TESTNET_EVIDENCE.md](../TESTNET_EVIDENCE.md) for measurements, limits and
the [persistent demo startup](../DEMO_HANDOFF.md). The acceptance command below creates another
transaction and cannot populate the persistent backend.

## Wallet operator

Use Node 22.13+ and Xcode Command Line Tools. From blockchain/light run

```sh
npm ci --ignore-scripts
./build.sh
node --test ../*.test.mjs
```

For a **new** dedicated testnet wallet only, run `node sync.cjs init` once.
The directory must not already exist. Existing B2 operators should skip init.
The wallet directory is `~/Library/Application Support/MedSec-Testnet`.
Keep it local and private. The seed is protected by file permissions, stored
unencrypted and suitable only for this testnet prototype. Never share it.
Keep the same anchors.sqlite across restarts. Do not run multiple instances.

Run `node bridge.mjs` for read-only service on 127.0.0.1:4000. It creates a
private service.env in the wallet directory and polls the chain every 30 s.
A fresh wallet can receive TAZ at the address printed by
`(cd "$HOME/Library/Application Support/MedSec-Testnet" && "$OLDPWD/.build/client" address)`.
With spendable Ironwood funds after three confirmations, `node check.mjs`
validates a real unsigned proposal and uses mocks for signing and broadcast.

## Historical B2 acceptance procedure (only repeat with separate authorization)

One operator runs the service and backend on the **same Mac**. Stop the
read-only process before starting the approved run. Only after wallet-owner
approval, set MEDSEC_TESTNET_APPROVAL for the bridge process alone to a unique
16–80 character run ID (letters, digits, underscore or hyphen). Start
`node bridge.mjs`. The first valid authenticated POST reserves this ID.
The policy permits a single Ironwood self-payment of 10,000 zatoshis with
a 10,000 zatoshi fee and the exact MEDSEC1 memo. Use an isolated session.

From backend, after verifying synchronized health and agreeing the window,
run once in a trusted shell on the wallet host

```sh
(
  set -a
  . "$HOME/Library/Application Support/MedSec-Testnet/service.env"
  set +a
  npm run test:zcash
)
```

Record submission time, time to first observed confirmation, mode, network,
confirmations, BLOCKCHAIN_ANCHOR and verdict. Restart read-only afterwards.
On timeout or ambiguous failure, stop and reconcile the wallet and anchor DB
before any further action. Never rotate the approval to retry. Do not expose
the local port or copy the wallet or service.env into Git or PR comments.

## Sources

The build verifies the [ZODL binary](https://github.com/zodl-inc/zodl-swift-wallet-sdk/releases/tag/8.2.1)
against the pinned SHA-256. The MIT-licensed protobuf definitions come from
[lightwallet-protocol](https://github.com/zcash/lightwallet-protocol/tree/main/walletrpc)
and [librustzcash](https://github.com/zcash/librustzcash/blob/main/zcash_client_backend/proto/proposal.proto).

# MedSec testnet service (B2 acceptance passed)

- [Prepared Mac startup and read-only preflight](DEMO_HANDOFF.md)
- [Privacy model, Why Zcash, judge Q&A and video script](WHY_ZCASH.md)
- [D1 checks and historical measurements](TESTNET_EVIDENCE.md)

For the existing demo use the handoff only. Keep sending disabled.
The D1 service changes require review before deployment.

For the **macOS arm64 light wallet** used in B2, follow [light/README.md](light/README.md).
It uses ZODL 8.2.1 and lightwalletd. The backend HTTP contract stays the same.
Run only one adapter. The real testnet E2E returned VALID with BLOCKCHAIN_ANCHOR PASS.
See [the evidence and persistent browser demo procedure](TESTNET_EVIDENCE.md).
A separate persistent credential passed verification after backend restart and in Chrome.
The original E2E used an in-memory backend. Do not rerun it to prepare the browser demo.

## Alternative zcashd RPC setup

Node 22.13+ with built-in SQLite. Run from blockchain with `node start.mjs`.
Offline tests use injected RPC fixtures only. Run `node --test *.test.mjs`.

Wallet owner: use a dedicated synced zcashd testnet wallet and authenticated
loopback RPC at 127.0.0.1:18232. Verify the wallet has finished scanning,
has spendable shielded funds in one pool and owns the unified address.
Inject ZCASH_RPC_USER, ZCASH_RPC_PASSWORD, BLOCKCHAIN_SERVICE_TOKEN
(random, at least 32 characters), ZCASH_ADDRESS and ZCASH_DB (absolute
persistent SQLite file outside the checkout) privately. Leave ZCASH_APPROVAL_ID
unset for read-only use. Health checks test chain, recent tip, estimated height
and wallet availability. They cannot certify funding or scan completion.

After owner approval for one synthetic registration, set ZCASH_APPROVAL_ID
to a unique run identifier and restart on an isolated workstation. The first
valid authenticated registration consumes that ID. z_sendmany requests a
0.0001 test-ZEC self-transfer with FullPrivacy and automatic fee. Use the
same DB across restarts and only one service per wallet. Never reset the DB
or rotate the run ID to retry. A pending operation can be polled by repeating
the same commitment. Missing operation ID, failed or forgotten job requires
manual wallet reconciliation. A 503 may mean broadcast already occurred.
Read-back uses gettransaction and z_viewtransaction, never the registration DB.

Backend developer: agree a window and one operator with the owner. Set
ZCASH_SERVICE_URL=http://127.0.0.1:4000 and inject ZCASH_SERVICE_TOKEN
matching BLOCKCHAIN_SERVICE_TOKEN. Check authenticated GET /health first.
From backend run `npm run test:zcash` exactly once after approval.
Record submit ms, time from submit response to first observed confirmation
(includes polling delay), network, mode, confirmation count, check and verdict.
Compare to 60 s submit and 5 s read limits. Stop the service and restart
read-only after the run. No wallet material or credentials in Git or issues.

## AI assistance disclosure

Significant parts of the Zcash service, wallet adapter integration, automated tests,
validation tooling and documentation were developed with OpenAI Codex under team
direction. Codex also assisted with debugging, executing checks and summarizing
evidence. The team is responsible for review and release decisions. AI assistance
does not constitute independent verification or a security audit.

See the [release and rollback procedure](DEMO_HANDOFF.md#release-and-rollback)
before changing the prepared Mac.

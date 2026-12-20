# MedSec Backend — Demo Guide

Exact commands to start the backend and walk through the seven-step demo, using the scripted client or raw `curl`.

> All data is synthetic. Read §0 first: whether step 2 is real Zcash or a simulation depends on the blockchain service you connect.

---

## 0. Real Zcash vs simulation — read first

| Blockchain service on `BLOCKCHAIN_SERVICE_URL` | Step 2 shows | Step 4 result |
|---|---|---|
| Team Zcash module (`blockchain/`, `mode: "zcash-testnet"`) | real testnet txid, confirmations | **`VALID`** once ≥ 1 confirmation |
| `npm run blockchain:sim` (`mode: "simulation"`) | simulated txid, labeled `simulation` | **`INDETERMINATE`** (`BLOCKCHAIN_ANCHOR: SIMULATED`) |
| nothing running | anchoring fails with `503 BLOCKCHAIN_UNAVAILABLE` | `INVALID` (`BLOCKCHAIN_ANCHOR: FAIL` — never anchored) |

The backend **never** reports `VALID` for a simulated, unconfirmed, or unreachable anchor. For the final video, use the real Zcash service.

### Demo script options

| Variable | Default | Purpose |
|---|---|---|
| `DEMO_API_URL` | `http://localhost:3001/api` | backend to drive |
| `DEMO_CONFIRM_TIMEOUT_S` | `600` | bounded wait for the anchor to confirm |
| `DEMO_POLL_INTERVAL_S` | `10` | status polling interval |
| `DEMO_CREDENTIAL_ID` | — | run steps 3–7 on a credential anchored **earlier** (steps 1–2 still run live on a new one); the script prints that this credential's transaction was **not** broadcast during the run |

### Honest strategy for slow testnet confirmations

1. Before recording, run `npm run demo` once against the real service and wait until step 2 shows `confirmed`. Note the credential ID it prints.
2. When recording, run `DEMO_CREDENTIAL_ID=<that id> npm run demo`. The live issuance and broadcast are shown (status `submitted` / pending), and verification uses the earlier, confirmed credential. Say so in the narration: *"this credential was anchored earlier today; the new one is still waiting for a block."*
3. Never present the earlier transaction as broadcast live, and never edit outputs.

---

## 1. Start

```bash
cd backend
npm install
cp .env.example .env
```

Edit `backend/.env`:

```bash
DATA_ENCRYPTION_KEY=<output of: openssl rand -base64 32>
BLOCKCHAIN_SERVICE_URL=http://localhost:4000
BLOCKCHAIN_SERVICE_TOKEN=<output of: openssl rand -hex 32>   # same value in the blockchain service
SEED_DEMO_PASSWORD=<your local demo password, min 12 chars>
```

Then, in three terminals:

```bash
# terminal 1 — blockchain service (ONE of these)
cd blockchain && <team Zcash service start command>     # real Zcash testnet
cd backend && npm run blockchain:sim                     # ⚠️ simulation only

# terminal 2 — backend
cd backend
npm run db:init        # resets the DB: demo accounts + issuer key
npm run dev            # → MedSec backend listening on http://localhost:3001/api

# terminal 3 — sanity check
curl -s http://localhost:3001/api/health
# {"data":{"status":"ok","blockchain":{"reachable":true,"mode":"zcash-testnet","network":"testnet"}}}
# (mode "simulation" with the simulator; reachable:false if no service is running)
```

---

## 2. Scripted demo (fastest)

```bash
cd backend && npm run demo
```

It logs in as clinic, student and university, then runs the seven steps and prints every verification check. Expected output (with the **simulator**; with real Zcash, step 4's last line reads `PASS … Commitment found in Zcash testnet transaction, N confirmation(s)` and the result is `VALID`):

```
[1/7] Clinic issues a signed credential (synthetic data)
  credential 41fad06c-…   Ed25519 keyId 8093b434077399d5   commitment 118df755…
[2/7] Register the credential commitment on the blockchain service
  submitted: txid 1de3c836… (mode simulation, network simulated)
  anchor status: confirmed
[3/7] Student grants access to Demo Technical University (holderName + fitForStudy only)
[4/7] University fetches the presentation and verifies it
  result: INDETERMINATE
    PASS        ACCESS_GRANT          Active grant until …
    PASS        ISSUER_SIGNATURE      Ed25519 signature valid for trusted key 8093b434077399d5
    PASS        DISCLOSURE_POLICY     All mandatory and granted claims present, no extras
    PASS        DISCLOSURE_INTEGRITY  2 of 2 disclosed claims match signed digests
    PASS        EXPIRATION            Valid until …
    PASS        REVOCATION            Not revoked
    SIMULATED   BLOCKCHAIN_ANCHOR     Commitment matches a SIMULATED anchor — not recorded on Zcash
  verified claims: {"fitForStudy":true,"holderName":"Aigerim Demo"}
[5/7] Private medical information stays hidden
  contains diagnosis/notes/dateOfBirth? no ✅
  university requests private data → HTTP 403 FORBIDDEN
[6/7] Altered credential is rejected (fitForStudy: true → false)
  result: INVALID
    FAIL        DISCLOSURE_INTEGRITY  Claim fitForStudy does not match the signed digest — value was altered
[7/7] Student revokes access
  university fetches presentation → HTTP 403 (Access grant has been revoked by the student.)
  result: INVALID
    FAIL        ACCESS_GRANT          Access grant was revoked by the student
    SKIPPED     … (all other checks)
```

---

## 3. Manual demo with curl

Requires `curl` and `jq`. Each role keeps its own cookie jar.

```bash
API=http://localhost:3001/api
O="Origin: http://localhost:5173"       # required on every POST (CSRF protection)
J="Content-Type: application/json"
PW=$(grep '^SEED_DEMO_PASSWORD=' .env | cut -d= -f2-)

login() {  # login <email> <cookie-jar>
  curl -s -c "$2" -X POST "$API/auth/login" -H "$O" -H "$J" \
    -d "{\"email\":\"$1\",\"password\":\"$PW\"}" | jq -r '.data.user.role'
}
login clinic@medsec.demo     /tmp/clinic.jar      # → clinic
login student@medsec.demo    /tmp/student.jar     # → student
login university@medsec.demo /tmp/uni.jar         # → university
```

### Step 1 — clinic issues a credential

```bash
EXP=$(date -u -v+1y +%Y-%m-%dT%H:%M:%S.000Z 2>/dev/null || date -u -d '+1 year' +%Y-%m-%dT%H:%M:%S.000Z)
CRED=$(curl -s -b /tmp/clinic.jar -X POST "$API/credentials" -H "$O" -H "$J" -d @- <<EOF | jq -r '.data.credential.id'
{
  "studentEmail": "student@medsec.demo",
  "type": "MEDICAL_FITNESS_CERTIFICATE",
  "expiresAt": "$EXP",
  "claims": { "holderName": "Aigerim Demo", "dateOfBirth": "2007-03-14", "fitForStudy": true,
              "vaccinationsUpToDate": true, "physicalActivityGroup": "special" },
  "privateData": { "diagnosisCodes": ["J45.0"], "clinicalNotes": "Synthetic record.",
                   "examiningPhysician": "Dr. Demo Physician" }
}
EOF
)
echo "$CRED"
curl -s -b /tmp/clinic.jar "$API/credentials/$CRED" | jq '.data.credential | {status, commitment, signature, blockchain: .blockchain.status}'
```

Expected: `201`; `status: "active"`, 64-hex `commitment`, `signature.algorithm: "Ed25519"`, `blockchain: "not_registered"`. The response contains **no** private data.

### Step 2 — register the commitment

```bash
curl -s -b /tmp/clinic.jar -X POST "$API/credentials/$CRED/anchor" -H "$O" -H "$J" -d '{}' | jq '.data.blockchain'
# 202 → {"status":"submitted","mode":"zcash-testnet"|"simulation","txid":"…",…}
curl -s -b /tmp/clinic.jar "$API/credentials/$CRED/anchor" | jq '.data.blockchain | {status, mode, confirmations}'
# repeat until "confirmed" (testnet: roughly one block, ~75 s; simulator: ~3 s)
```

Only the commitment is sent to the blockchain service — no IDs, names or medical data.

### Step 3 — student grants access

```bash
UNI=$(curl -s -b /tmp/student.jar "$API/organizations?type=university" \
      | jq -r '.data.organizations[] | select(.name=="Demo Technical University") | .id')
GRANT=$(curl -s -b /tmp/student.jar -X POST "$API/grants" -H "$O" -H "$J" \
  -d "{\"credentialId\":\"$CRED\",\"universityId\":\"$UNI\",\"disclosedClaims\":[\"holderName\",\"fitForStudy\"],\"durationDays\":7}" \
  | jq -r '.data.grant.id')
echo "$GRANT"
```

Expected: `201`, grant `status: "active"`. Omitting `holderName` or `fitForStudy` → `400` (mandatory claims). A second identical grant → `409`.

### Step 4 — university verifies

```bash
curl -s -b /tmp/uni.jar "$API/grants/$GRANT/presentation" | jq '.data.presentation' > /tmp/presentation.json
jq '.disclosures' /tmp/presentation.json          # only holderName and fitForStudy
jq '{presentation: .}' /tmp/presentation.json \
  | curl -s -b /tmp/uni.jar -X POST "$API/verifications" -H "$O" -H "$J" -d @- \
  | jq '.data.verification | {result, checks: [.checks[] | "\(.status) \(.name)"], verifiedClaims}'
```

Expected: `VALID` with real Zcash (all 7 checks `PASS`); `INDETERMINATE` with the simulator.

### Step 5 — private data stays hidden

```bash
grep -Ec 'J45|Synthetic record|Physician|2007-03-14' /tmp/presentation.json    # → 0
curl -s -b /tmp/uni.jar "$API/credentials/$CRED/private" | jq '.error.code'    # → "FORBIDDEN" (403)
curl -s -b /tmp/student.jar "$API/credentials/$CRED/private" | jq '.data.integrity'   # → "PASS" (owner can read)
```

### Step 6 — altered credential is rejected

```bash
jq '{presentation: (.disclosures |= map(if .name=="fitForStudy" then .value=false else . end))}' /tmp/presentation.json \
  | curl -s -b /tmp/uni.jar -X POST "$API/verifications" -H "$O" -H "$J" -d @- \
  | jq '.data.verification | {result, failed: [.checks[] | select(.status=="FAIL") | .detail]}'
# → {"result":"INVALID","failed":["Claim fitForStudy does not match the signed digest — value was altered"]}
```

Other tampering to try: change `.credential.payload.expiresAt` → `ISSUER_SIGNATURE: FAIL` and `BLOCKCHAIN_ANCHOR: FAIL`; delete a disclosure → `DISCLOSURE_POLICY: FAIL`.

### Step 7 — student revokes access

```bash
curl -s -b /tmp/student.jar -X POST "$API/grants/$GRANT/revoke" -H "$O" -H "$J" -d '{}' | jq -r '.data.grant.status'   # → revoked
curl -s -b /tmp/uni.jar "$API/grants/$GRANT/presentation" | jq '.error'      # → 403 FORBIDDEN, "...revoked by the student."
jq '{presentation: .}' /tmp/presentation.json \
  | curl -s -b /tmp/uni.jar -X POST "$API/verifications" -H "$O" -H "$J" -d @- | jq -r '.data.verification.result'   # → INVALID
```

### Extra checks

```bash
# Unauthorized university: other org cannot see the grant
login university2@medsec.demo /tmp/uni2.jar
curl -s -b /tmp/uni2.jar "$API/grants/$GRANT/presentation" | jq '.error.code'   # → "NOT_FOUND"

# Student's access history
curl -s -b /tmp/student.jar "$API/audit-logs?limit=10" | jq -r '.data.events[] | "\(.timestamp) \(.action) \(.outcome) \(.actor.organizationName // .actor.role // "-")"'

# CSRF: POST without Origin is rejected
curl -s -X POST "$API/auth/login" -H "$J" -d '{"email":"x@y.z","password":"x"}' | jq '.error.code'   # → "ORIGIN_NOT_ALLOWED"

# Revoked credential (clinic)
curl -s -b /tmp/clinic.jar -X POST "$API/credentials/$CRED/revoke" -H "$O" -H "$J" -d '{"reason":"ISSUED_IN_ERROR"}' | jq -r '.data.credential.status'  # → revoked
```

---

## 4. Three-minute video plan (browser UI, genuine Zcash testnet)

**Hard limit: 3:00** (official rule). Record in the browser at `http://localhost:5173` on the team's **prepared demo machine**, following [`blockchain/DEMO_HANDOFF.md`](../blockchain/DEMO_HANDOFF.md):
- run the read-only preflight first;
- the bridge must start in **read-only** mode;
- the header must show `Zcash testnet`.

**No new transaction is broadcast for the video.**
- Blockchain evidence comes from the **persistent synthetic demo credential**, anchored earlier on 2026-12-20 in txid `9184a744…0673`, block 4765836 (DOCUMENTED BY TEAM; inclusion VERIFIED on a public testnet explorer).
- Say so in the narration. Never present it as broadcast live.
- A newly issued credential in scene 2 stays `not_registered`. Do **not** press "Register commitment" on camera unless the wallet owner has explicitly authorized a new transaction.

**Accounts** (synthetic, from the prepared demo profile): clinic, student and university demo accounts. Log in **before** recording; do not show the password.

**Do not show:**
- passwords, session cookies or DevTools Network panels with cookies;
- `.env` files, terminals with tokens, wallet balances or keys;
- the credential UUID in URLs (`DEMO_HANDOFF.md`, "Presentation and recovery").

| # | Time | Scene | What is live | Expected UI / result |
|---|---|---|---|---|
| 1 | 0:00–0:20 | Problem and value: admission needs proof of fitness, not diagnoses | narration (+ title card) | — |
| 2 | 0:20–0:45 | **Clinic** issues a new synthetic credential ("Issue credential"), opens "View credential" → "Signature and commitment" | **live** | card created; `Ed25519 · Key …`; commitment hash; status `not_registered` |
| 3 | 0:45–1:10 | **Clinic** opens the **persistent demo credential**: anchor box with `zcash-testnet`, txid, confirmations; optionally the txid on a public testnet explorer (shows a shielded tx, not the memo) | live UI, **pre-recorded registration** (say "anchored earlier today") | `confirmed`, ≥ 1 confirmation |
| 4 | 1:10–1:40 | **Student** shows the share dialog: full name + fitness locked as mandatory, other claims optional, duration in days. Reuse the active grant for Demo Technical University (DEMO_HANDOFF: do not create or revoke grants during preflight) | live | permission active with expiry date |
| 5 | 1:40–2:10 | **University**: "Review & verify" → "Verify credential" on the persistent credential | **live verification** against the read-only service | green **VALID**; 7 checks PASS incl. `BLOCKCHAIN_ANCHOR` ("Commitment found in Zcash testnet transaction, N confirmation(s)"); no date of birth, diagnoses or notes visible |
| 6 | 2:10–2:30 | University: "Test modified credential" | live | red **INVALID**, `DISCLOSURE INTEGRITY: FAIL` |
| 7 | 2:30–2:45 | **Student** revokes the grant ("Revoke access" → "Confirm revocation") | live | university view: "Access is no longer available." |
| 8 | 2:45–3:00 | Summary: diagnoses never leave clinic and student; only a commitment in an encrypted memo goes on-chain; not ZK, revocation cannot erase disclosed data | narration | — |

**Grant handling.** Revoking in scene 7 ends the persistent grant. Before any re-recording, the student must create a new grant for the university. That is a normal student action and needs no transaction. Coordinate with the frontend developer; the DEMO_HANDOFF rule about not touching grants applies to the preflight only.

**Backup if testnet or the bridge is unavailable:**
1. Stop and re-run the preflight. Never attach a txid manually and never substitute the simulator as Zcash.
2. If it cannot be fixed in time, record scenes 2, 4, 6 and 7 with the simulator. The UI shows `SIMULATED — not on Zcash` and amber `INDETERMINATE`; say so explicitly.
3. Show the genuine evidence separately as **recorded evidence**: the two txids on a public testnet explorer plus `blockchain/TESTNET_EVIDENCE.md`. Label it "earlier verified run, not live".

**Blockchain evidence to show** (real service only): the txid, the confirmation count and the network label in the anchor box, and `BLOCKCHAIN_ANCHOR: PASS` with its detail ("Commitment found in Zcash testnet transaction, N confirmation(s)"). The evidence is the service reading back the memo commitment and the backend comparing it with the hash of the presented payload. An explorer page only proves that a transaction exists; it cannot show a shielded memo.


## 5. Recovery steps for common demo failures

| Symptom | Cause | Fix |
|---|---|---|
| `ORIGIN_NOT_ALLOWED` | POST without an allowed `Origin` (curl) or the frontend runs on another port | add `-H "Origin: http://localhost:5173"`; or add the UI origin to `ALLOWED_ORIGINS` and restart |
| UI login fails with "origin not allowed" | browser opened at `http://127.0.0.1:5173` (the URL Vite prints) but `.env` allows only `localhost` | open `http://localhost:5173`, or use the current `.env.example` value of `ALLOWED_ORIGINS` (both loopback origins) and restart the backend |
| UI header: "Blockchain service disconnected" | service on `:4000` not running or wrong token | start it; check `BLOCKCHAIN_SERVICE_URL` / token; reload |
| UI: "Registration outcome needs confirmation" | ambiguous anchor timeout; the tx may exist | press "Check registration status". Enable a new submission **only** after the wallet owner confirms no broadcast |
| Login works, then every call returns `401` | cookie not stored: `NODE_ENV=production` on plain HTTP (Secure cookie), cookie path mismatch, or a direct cross-origin call without `credentials: "include"` | use `NODE_ENV=development` locally; call through the Vite proxy `/api` |
| `401` after a break | idle session expired (60 min) | log in again |
| Health shows `reachable: false` | blockchain service not running, wrong URL or port | start it; check `BLOCKCHAIN_SERVICE_URL` |
| Anchor `502 BLOCKCHAIN_ERROR` | wrong `BLOCKCHAIN_SERVICE_TOKEN` or a contract-violating response | use the same token on both sides; check the service against `docs/api.md` §5 |
| Anchor `503 … may still have been broadcast` | submission timeout (ambiguous) | **do not retry blindly**: check the wallet/service for `MEDSEC1:<commitment>` first |
| Step 4 `INDETERMINATE` | anchor not confirmed yet, service down, or simulator | wait and re-verify; or use `DEMO_CREDENTIAL_ID` (above) |
| Anchor status `failed` | memo commitment mismatch, tx not found after 10 min, or a mode change | inspect the service logs; re-anchor (allowed after `failed`) |
| Grant `409` | an active grant already exists (interrupted run) | the demo script revokes it automatically; manually: `POST /api/grants/:id/revoke` |
| Simulator restarted → anchors `failed` | the simulator stores transactions in memory only | re-anchor, or `npm run db:init` |

## 6. Reset

```bash
npm run db:init     # wipes the local DB and re-seeds (issuer key files are kept)
```

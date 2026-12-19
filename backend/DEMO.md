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

## 4. Three-minute video plan (browser UI, all three services)

**Hard limit: 3:00.** Record in the browser at `http://localhost:5173`. Use three browser profiles or windows (clinic, student, university) that are already logged in, so no time is spent typing passwords. The terminal running `npm run demo` is optional backup evidence only.

**Status: PENDING genuine Zcash.** Scenes 2 and 4 are only valid for the final video with the real `blockchain/` service (`mode: "zcash-testnet"`). With the simulator, the UI shows `SIMULATED — not on Zcash` and the result is amber `INDETERMINATE`. Such a recording must say so and must not be presented as Zcash.

**Accounts** (synthetic; password = `SEED_DEMO_PASSWORD`): `clinic@medsec.demo`, `student@medsec.demo`, `university@medsec.demo`. `university2@medsec.demo` is optional, for the unauthorized-university check.

**Synthetic credential data** (type it in the clinic's "Issue credential" dialog):

| Field | Value |
|---|---|
| Full name | `Aigerim Demo` |
| Date of birth | `2007-03-14` |
| Fitness for study | Yes |
| Vaccinations | Yes |
| Physical activity group | main |
| Diagnosis codes (private) | `J45.0` |
| Clinical notes (private) | `Mild intermittent asthma, controlled. Synthetic record.` |
| Examining physician (private) | `Dr. Demo Physician` |

| # | Time | Scene | Expected UI state | Expected API / result |
|---|---|---|---|---|
| 1 | 0:00–0:25 | Problem in one sentence. The **clinic** clicks "Issue credential" and fills the form | New card "Aigerim Demo", status active. "View credential" → "Signature and commitment" shows `Ed25519 · Key …` and the commitment hash | `POST /api/credentials` → `201`, `blockchain.status: not_registered` |
| 2 | 0:25–0:55 | Clinic clicks "Register commitment" | Header and anchor box show `Zcash testnet`; `submitted` → `confirmed`; txid and an HTTPS explorer link | `POST …/anchor` → `202` `zcash-testnet`; later `GET …/anchor` → `confirmed`, confirmations ≥ 1 |
| 3 | 0:55–1:20 | **Student**: "Share access" → Demo Technical University; full name + fitness (locked, mandatory); duration 7 days → "Grant access" | Permission listed as active, with its expiry date | `POST /api/grants` → `201` |
| 4 | 1:20–1:50 | **University**: "Review & verify" → "Verify credential" | Green **VALID** banner; 7 checks PASS including `BLOCKCHAIN_ANCHOR` | `POST /api/verifications` → `result: "VALID"` |
| 5 | 1:50–2:05 | Point out what the university sees | Only full name and fitness; no date of birth, no diagnoses, no notes | presentation contains 2 disclosures; `GET …/private` as university → `403` |
| 6 | 2:05–2:25 | University: "Test modified credential" (flips fitness locally) | Red **INVALID**; `DISCLOSURE INTEGRITY: FAIL` | `result: "INVALID"` |
| 7 | 2:25–2:45 | **Student**: Access permissions → "Revoke access" → "Confirm revocation" | Permission shows `revoked`; the university dialog shows "Access is no longer available." within ~15 s | `POST /api/grants/:id/revoke` → `200` |
| 8 | 2:45–3:00 | University tries again; student opens "Access history" | No claims and no verify button. History lists issuance, grant, access, verification, revocation | presentation → `403`; re-verification of an old copy → `INVALID` (`ACCESS_GRANT: FAIL`) |

**Blockchain evidence to show** (real service only): the txid, the confirmation count and the network label in the anchor box, and `BLOCKCHAIN_ANCHOR: PASS` with its detail ("Commitment found in Zcash testnet transaction, N confirmation(s)"). The evidence is the service reading back the memo commitment and the backend comparing it with the hash of the presented payload. An explorer page only proves that a transaction exists; it cannot show a shielded memo.

**If testnet confirmation is slow** (honest strategy, see §0):

1. Before recording, anchor one synthetic credential and wait until it is `confirmed`.
2. In the video, show scenes 1–2 live on a new credential (it may stay `submitted`).
3. Say explicitly: *"this second credential was anchored earlier today; the new one is still waiting for a block."*
4. Run scenes 3–8 on the earlier credential.

Never present the earlier transaction as broadcast live, never edit the confirmation count, and never present simulated output as Zcash.

**Before recording:**
- `npm run db:init` for a clean history;
- all 3 services healthy (header shows `Zcash testnet`);
- browser at `http://localhost:5173` (not `127.0.0.1` unless it is in `ALLOWED_ORIGINS`);
- close DevTools unless scene 5 shows the Network tab.

The UI-specific recovery steps are in §5.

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

# MedSec — Shared API Contract

**Status:** v0.4.1 (non-breaking clarifications to v0.4) — approved by the team on 2026-12-19. Implementation in progress on `feature/api`.
**Owner:** `feature/api` (backend). Changes to sections 5 (blockchain service) and 3 (crypto formats) must be agreed with `feature/zcash`; changes to request/response shapes must be agreed with `feature/ui`.

> All data used by MedSec is **synthetic**. MedSec is a hackathon prototype. It is not production-ready and makes no claim of regulatory compliance (HIPAA, GDPR, Kazakhstan personal-data law, etc.).

---

## 0. Components and responsibilities

```
 ┌────────────┐  HTTPS/JSON (cookie session)   ┌──────────────┐  HTTP/JSON (service token)  ┌──────────────────┐
 │ frontend/  │ ─────────────────────────────▶ │  backend/    │ ──────────────────────────▶ │  blockchain/     │
 │ (UI)       │        Public API (§4)         │  Express +   │   Blockchain service API    │  Zcash anchoring │
 └────────────┘                                │  SQLite      │           (§5)              │  service         │
                                               └──────────────┘                             └──────────────────┘
```

| Component | Owns | Never receives |
|---|---|---|
| backend | users, sessions, credentials, encryption, signatures, consent, verification decisions, audit log | — |
| frontend | presentation only; **no authorization decisions** | private clinical data when logged in as a university |
| blockchain | submitting / reading Zcash transactions that carry a 32-byte commitment | **any** medical data, names, IDs, claim values |

What each mechanism proves (keep this wording consistent in UI, README, and video):

| Mechanism | What it proves | What it does NOT prove |
|---|---|---|
| Ed25519 signature | The credential payload was issued by the holder of the clinic's key and was not modified since | That the medical content is true |
| Salted SHA-256 claim digests (selective disclosure) | A disclosed claim value is exactly the value the clinic signed, while undisclosed claims stay hidden | Nothing about undisclosed claims. **This is not a zero-knowledge proof.** |
| Zcash commitment anchor | The credential commitment existed no later than the block time of the anchoring transaction | Truth, authorship, or legal validity of the credential. Revocation is **not** recorded on-chain in v1 |
| AES-256-GCM | Private clinical notes are unreadable in the DB without the server key | Protection against a compromised server process (server holds the key) |

---

## 1. Conventions

- **Base URL (dev):** `http://localhost:3001/api`
- **Frontend dev setup:** use a Vite dev proxy (`/api` → `http://localhost:3001`) so the session cookie is same-origin. CORS with credentials is additionally allowed for `FRONTEND_ORIGIN` (default `http://localhost:5173`).
- **Content type:** all request and response bodies are `application/json; charset=utf-8`. State-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) **must** send `Content-Type: application/json`, otherwise `415`.
- **Timestamps:** ISO 8601 UTC strings, e.g. `"2026-12-19T10:00:00.000Z"`. Dates without time: `"YYYY-MM-DD"`.
- **IDs:** UUID v4 strings.
- **Hex:** lowercase. **base64url:** RFC 4648 §5, no padding.
- **Unknown fields** in request bodies are rejected (`400 VALIDATION_ERROR`) — Zod `.strict()`.

### 1.1 Response envelope

Success:

```json
{ "data": { } }
```

Error:

```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "You do not have permission to perform this action.",
    "requestId": "8d1f5a2e-...",
    "details": [ { "path": "claims.fitForStudy", "message": "Expected boolean" } ]
  }
}
```

`details` is present only for `VALIDATION_ERROR`. Error messages never contain stack traces, SQL, secrets, or medical data.

### 1.2 Error codes

| HTTP | code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Body/query/params failed schema validation |
| 401 | `UNAUTHENTICATED` | No session, expired session, or wrong credentials at login |
| 403 | `FORBIDDEN` | Authenticated, but the **role** is not allowed to call this endpoint, or consent (grant) is no longer active |
| 403 | `ORIGIN_NOT_ALLOWED` | State-changing request without an allowed `Origin` header (CSRF protection, §1.3) |
| 404 | `NOT_FOUND` | Object does not exist **or** the caller is not allowed to see it (object-level access control never reveals existence) |
| 409 | `CONFLICT` | Duplicate active grant, already revoked, already anchored, etc. `message` explains |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | Missing `Content-Type: application/json`, unsupported charset, or unsupported `Content-Encoding` |
| 429 | `RATE_LIMITED` | Too many login attempts |
| 502 | `BLOCKCHAIN_ERROR` | Blockchain service answered with an error |
| 503 | `BLOCKCHAIN_UNAVAILABLE` | Blockchain service unreachable / timed out / not configured |
| 500 | `INTERNAL_ERROR` | Anything else (details only in server logs, without sensitive data) |

### 1.3 Authentication & sessions

**Session cookie**

- Login sets cookie `medsec_session`: opaque 256-bit random token (CSPRNG).
- Attributes: `HttpOnly`, `SameSite=Strict`, `Path=/api`, `Secure` when `NODE_ENV=production` (plain HTTP on `localhost` in dev only). No `Domain` attribute (host-only cookie).
- Expiry: 8 h absolute **and** 60 min idle; both enforced server-side, not only via cookie `Max-Age`.
- A new token is issued on every login (no session fixation); logout deletes the server-side session and clears the cookie.
- The server stores only `SHA-256(token)` in the `sessions` table, so a leaked DB does not leak usable sessions.
- Passwords are hashed with `scrypt` (Node.js crypto, per-user 16-byte random salt), compared in constant time.
- Login is rate-limited per IP + email.
- Frontend must send `credentials: "include"` (fetch) / `withCredentials: true` (axios).

**CSRF protection (defence in depth — no single control is relied on)**

1. `SameSite=Strict` cookie.
2. **Origin validation:** every `POST`/`PUT`/`PATCH`/`DELETE` request (including `/api/auth/login`) must carry an `Origin` header whose value is exactly one of `ALLOWED_ORIGINS` (env, comma-separated; default `http://localhost:5173`). Missing or non-matching `Origin` → `403 ORIGIN_NOT_ALLOWED`. All modern browsers send `Origin` on these methods; non-browser clients (tests, curl) must set it explicitly, e.g. `-H "Origin: http://localhost:5173"`.
3. `Content-Type: application/json` required (blocks HTML-form submissions).
4. CORS: `Access-Control-Allow-Origin` is only ever set to a member of `ALLOWED_ORIGINS`, never `*`, with `Access-Control-Allow-Credentials: true`.

With the Vite proxy, the browser's `Origin` is `http://localhost:5173`; the proxy forwards it unchanged (`changeOrigin` only rewrites `Host`).

**Other headers:** `helmet` defaults; `Cache-Control: no-store` on all `/api` responses (medical data must not be cached by browsers or proxies).

### 1.4 Roles

| Role | Belongs to organization | Can |
|---|---|---|
| `clinic` | yes (type `clinic`) | issue, view, revoke credentials of **its own organization**; request blockchain anchoring |
| `student` | no | view **own** credentials and own private data; create/revoke grants; view own access history |
| `university` | yes (type `university`) | see grants addressed to **its own organization**; fetch presentations; run verifications |

---

## 2. Data shapes (shared JSON objects)

### 2.1 `User`

```json
{
  "id": "uuid",
  "email": "student@medsec.demo",
  "displayName": "Aigerim Demo",
  "role": "student",
  "organization": null
}
```

For `clinic` / `university`, `organization` is an `OrganizationRef`.

### 2.2 `OrganizationRef`

```json
{ "id": "uuid", "name": "Synthetic City Clinic No. 1", "type": "clinic" }
```

`type`: `"clinic" | "university"`.

### 2.3 Credential type and claims (v1)

v1 supports exactly one credential type, inspired by the medical certificate required for university admission (form 086/u):

`type = "MEDICAL_FITNESS_CERTIFICATE"`

**Public claims** (selectively disclosable, signed via salted digests):

| Claim name | Type | Example |
|---|---|---|
| `holderName` | string, 1–120 chars | `"Aigerim Demo"` |
| `dateOfBirth` | `YYYY-MM-DD` | `"2007-03-14"` |
| `fitForStudy` | boolean | `true` |
| `vaccinationsUpToDate` | boolean | `true` |
| `physicalActivityGroup` | `"main" \| "preparatory" \| "special"` | `"main"` |

**Disclosure policy** (server-enforced, per credential type):

| Claim | Policy | Rationale |
|---|---|---|
| `holderName` | **mandatory** | The university must be able to match the credential to an applicant |
| `fitForStudy` | **mandatory** | This is the purpose of the certificate |
| `dateOfBirth` | optional | Only needed if the university asks for it |
| `vaccinationsUpToDate` | optional | |
| `physicalActivityGroup` | optional | Only relevant for PE scheduling |

- `POST /api/grants` rejects `disclosedClaims` that omit a mandatory claim (`400 VALIDATION_ERROR`).
- Verification fails (`DISCLOSURE_POLICY: FAIL` → `INVALID`) if the presentation is missing **any** claim that is mandatory **or** listed in the grant's `disclosedClaims`, contains a claim not listed in the grant, or contains a claim twice. An incomplete presentation can never pass.

**Private medical data** (AES-256-GCM encrypted at rest, **never** sent to universities or the blockchain service):

| Field | Type | Example (synthetic) |
|---|---|---|
| `diagnosisCodes` | string[] (ICD-10 format), 0–20 items | `["J45.0"]` |
| `clinicalNotes` | string, 0–4000 chars | `"Mild intermittent asthma, controlled. Synthetic record."` |
| `examiningPhysician` | string, 1–120 chars | `"Dr. Demo Physician"` |

### 2.4 `Credential` — full view (issuing clinic and owning student only)

```json
{
  "id": "uuid",
  "type": "MEDICAL_FITNESS_CERTIFICATE",
  "status": "active",
  "issuer": { "id": "uuid", "name": "Synthetic City Clinic No. 1", "type": "clinic" },
  "student": { "id": "uuid", "displayName": "Aigerim Demo" },
  "issuedAt": "2026-12-19T10:00:00.000Z",
  "expiresAt": "2027-12-19T10:00:00.000Z",
  "revokedAt": null,
  "revocationReason": null,
  "claims": {
    "holderName": "Aigerim Demo",
    "dateOfBirth": "2007-03-14",
    "fitForStudy": true,
    "vaccinationsUpToDate": true,
    "physicalActivityGroup": "main"
  },
  "commitment": "64 hex chars",
  "signature": { "algorithm": "Ed25519", "keyId": "16 hex chars", "value": "base64url" },
  "blockchain": { "...": "see BlockchainAnchor" },
  "hasPrivateData": true
}
```

- `status` is derived: `"revoked"` if `revokedAt` set, else `"expired"` if `expiresAt <= now`, else `"active"`.
- `revocationReason`: `"ISSUED_IN_ERROR" | "SUPERSEDED" | "STATUS_CHANGED" | "OTHER" | null`. Universities only ever see `status`, never the reason.
- Private medical data is **not** included here; it has its own endpoint (§4.3).

### 2.5 `BlockchainAnchor`

```json
{
  "status": "confirmed",
  "mode": "zcash-testnet",
  "network": "testnet",
  "txid": "64 hex chars",
  "confirmations": 3,
  "blockHeight": 3123456,
  "blockTime": "2026-12-19T10:03:12.000Z",
  "requestedAt": "2026-12-19T10:01:00.000Z",
  "lastCheckedAt": "2026-12-19T10:05:00.000Z",
  "explorerUrl": "https://... or null"
}
```

- `status`: `"not_registered" | "submitted" | "confirmed" | "failed"`.
- `mode`: `"zcash-testnet" | "zcash-mainnet" | "simulation" | null`. Reported **by the blockchain service**, stored per anchor at submission time, and shown in the UI verbatim.
- **Simulation is never real verification.** An anchor with `mode = "simulation"` yields `BLOCKCHAIN_ANCHOR: SIMULATED` during verification, which can never produce `result: "VALID"` (§2.8). The UI must render simulated anchors with an explicit "SIMULATED — not on Zcash" label and must not show a transaction/explorer link for them.
- If the service later reports a different `mode` than the one stored for the anchor (e.g. anchored in simulation, service now on testnet), the check is `FAIL`.

### 2.6 `AccessGrant`

```json
{
  "id": "uuid",
  "credentialId": "uuid",
  "credentialType": "MEDICAL_FITNESS_CERTIFICATE",
  "student": { "id": "uuid", "displayName": "Aigerim Demo" },
  "university": { "id": "uuid", "name": "Demo Technical University", "type": "university" },
  "disclosedClaims": ["holderName", "fitForStudy", "physicalActivityGroup"],
  "status": "active",
  "createdAt": "2026-12-19T10:10:00.000Z",
  "expiresAt": "2026-12-26T10:10:00.000Z",
  "revokedAt": null
}
```

`status` derived: `"revoked" | "expired" | "active"`. At most **one active grant per (credential, university)**.

### 2.7 `Presentation` (what a university receives)

Self-contained and verifiable offline with the issuer's public key (§4.8). Contains **only** the disclosed claims; undisclosed claims are present only as salted digests inside the signed payload.

```json
{
  "format": "medsec-presentation-v1",
  "grantId": "uuid",
  "credential": {
    "payload": { "...": "SignedPayload, see §3.2" },
    "signature": { "algorithm": "Ed25519", "keyId": "16 hex chars", "value": "base64url" }
  },
  "disclosures": [
    { "name": "holderName", "value": "Aigerim Demo", "salt": "base64url" },
    { "name": "fitForStudy", "value": true, "salt": "base64url" },
    { "name": "physicalActivityGroup", "value": "main", "salt": "base64url" }
  ],
  "anchor": { "network": "testnet", "txid": "64 hex chars or null" }
}
```

### 2.8 `VerificationResult`

```json
{
  "id": "uuid",
  "verifiedAt": "2026-12-19T10:15:00.000Z",
  "grantId": "uuid",
  "credentialId": "uuid",
  "result": "VALID",
  "checks": [
    { "name": "ACCESS_GRANT",        "status": "PASS", "detail": "Active grant for this university" },
    { "name": "ISSUER_SIGNATURE",    "status": "PASS", "detail": "Ed25519 signature valid for key 3fa1c0d2e4b59a71" },
    { "name": "DISCLOSURE_POLICY",   "status": "PASS", "detail": "All mandatory and granted claims present, no extras" },
    { "name": "DISCLOSURE_INTEGRITY","status": "PASS", "detail": "3 of 3 disclosed claims match signed digests" },
    { "name": "EXPIRATION",          "status": "PASS", "detail": "Expires 2027-12-19" },
    { "name": "REVOCATION",          "status": "PASS", "detail": "Not revoked" },
    { "name": "BLOCKCHAIN_ANCHOR",   "status": "PASS", "detail": "Commitment found in Zcash testnet tx, 3 confirmations" }
  ],
  "verifiedClaims": { "holderName": "Aigerim Demo", "fitForStudy": true, "physicalActivityGroup": "main" },
  "blockchain": { "mode": "zcash-testnet", "network": "testnet", "txid": "…", "confirmations": 3 }
}
```

- `checks[].status`: `"PASS" | "FAIL" | "UNAVAILABLE" | "SIMULATED" | "SKIPPED"`. `SIMULATED` only occurs for `BLOCKCHAIN_ANCHOR`.
- `result` rules (strict, evaluated in this order):
  1. `"INVALID"` — any check is `FAIL`.
  2. `"INDETERMINATE"` — no `FAIL`, but at least one check is `UNAVAILABLE` or `SIMULATED` (blockchain service down, anchor unconfirmed, or anchor only simulated). **Never shown as valid.**
  3. `"VALID"` — every check is `PASS`.
  - `SKIPPED` only appears after `ACCESS_GRANT: FAIL` (so the result is already `INVALID`); defensively it is treated like `UNAVAILABLE`.
- `blockchain.mode` is always echoed so the UI can label simulated results.
- `verifiedClaims` is `null` unless `ISSUER_SIGNATURE`, `DISCLOSURE_POLICY`, and `DISCLOSURE_INTEGRITY` all `PASS`.
- If `ACCESS_GRANT` fails, all remaining checks are `SKIPPED`, `verifiedClaims` is `null`, and nothing about the credential is returned.

---

## 3. Cryptographic formats (normative)

These rules must be reproducible byte-for-byte by anyone verifying a presentation.

### 3.1 Canonical JSON (MedSec-CJSON v1)

`canonical(x)` is defined recursively. It is a strict subset of RFC 8785 (JCS) — because floats are forbidden, the output is identical to JCS for every value MedSec produces.

| Value | Serialization |
|---|---|
| `null` | `null` |
| `true` / `false` | `true` / `false` |
| integer | decimal, no leading `+`, no leading zeros, no exponent; must satisfy `Number.isSafeInteger` (`-0` serialized as `0`) |
| non-integer number, `NaN`, `Infinity` | **error** — not allowed |
| string | exactly `JSON.stringify(s)` (escapes `"` `\` and U+0000–U+001F; all other characters, including non-ASCII, emitted literally). Lone surrogates → **error** |
| array | `[` + elements joined by `,` + `]`, order preserved |
| object | `{` + members `"key":value` joined by `,` + `}`; keys sorted ascending by UTF-16 code units (JavaScript default `Array.prototype.sort()`); keys must be unique |
| `undefined`, functions, `Date`, `BigInt`, Map, Set, class instances | **error** — not allowed |

- No whitespace anywhere outside strings.
- Output is encoded as **UTF-8 bytes** (no BOM) before hashing or signing.
- Strings are **not** Unicode-normalized by `canonical`; instead the backend normalizes every string claim to **NFC** at issuance, before computing digests, so the signed value is what is stored and disclosed.
- Timestamps in the payload are produced with `Date.prototype.toISOString()` → always `YYYY-MM-DDTHH:mm:ss.sssZ`.
- Dates (`dateOfBirth`) are `YYYY-MM-DD` strings.

Reference implementation (TypeScript, normative together with the table):

```ts
export function canonical(value: unknown): string {
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean": return value ? "true" : "false";
    case "number":
      if (!Number.isSafeInteger(value)) throw new Error("canonical: only safe integers allowed");
      return Object.is(value, -0) ? "0" : String(value);
    case "string":
      if (!value.isWellFormed()) throw new Error("canonical: lone surrogate");
      return JSON.stringify(value);
    case "object": {
      if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
      if (Object.getPrototypeOf(value) !== Object.prototype) throw new Error("canonical: plain objects only");
      const obj = value as Record<string, unknown>;
      return "{" + Object.keys(obj).sort()
        .map((k) => JSON.stringify(k) + ":" + canonical(obj[k])).join(",") + "}";
    }
    default: throw new Error(`canonical: unsupported type ${typeof value}`);
  }
}
```

Test vector:

```
canonical({ "b": [true, null, 2], "a": "Ä\n" })  ==  {"a":"Ä\n","b":[true,null,2]}
// where \n is the two-character escape sequence backslash-n
```

### 3.2 Signed payload

```json
{
  "v": 1,
  "id": "credential uuid",
  "type": "MEDICAL_FITNESS_CERTIFICATE",
  "issuer": { "orgId": "uuid", "keyId": "16 hex chars" },
  "subject": "student user uuid",
  "issuedAt": "ISO 8601",
  "expiresAt": "ISO 8601",
  "claimDigests": {
    "dateOfBirth": "hex sha256",
    "fitForStudy": "hex sha256",
    "holderName": "hex sha256",
    "physicalActivityGroup": "hex sha256",
    "vaccinationsUpToDate": "hex sha256"
  },
  "privateDataDigest": "hex sha256",
  "nonce": "base64url, 32 random bytes"
}
```

### 3.3 Claim digest (selective disclosure)

For each public claim, the issuer draws `salt` = 16 random bytes (CSPRNG), base64url-encoded.

```
claimDigest = hex( SHA-256( canonical([salt, name, value]) ) )
```

The verifier recomputes the digest from a `{name, value, salt}` disclosure and compares it with `payload.claimDigests[name]`. Without the salt, an undisclosed claim cannot be brute-forced (e.g. `fitForStudy` has only two values — the salt is what prevents guessing).

### 3.4 Private data digest

```
privateDataDigest = hex( SHA-256( canonical([privateSalt, privateData]) ) )
```

`privateSalt` (16 random bytes) is stored encrypted together with the private data. This binds the encrypted clinical record to the signature without revealing it.

### 3.5 Signature

```
signature.value = base64url( Ed25519.sign( issuerPrivateKey, canonical(payload) ) )
keyId           = first 16 hex chars of hex( SHA-256( SPKI DER of issuer public key ) )
```

One persistent Ed25519 key pair per clinic organization (see §3.8).

### 3.6 Credential commitment (the value anchored on Zcash)

```
commitment = hex( SHA-256( canonical(payload) ) )      // 64 hex chars = 32 bytes
```

The payload already contains random salts and a 32-byte random `nonce`, so the commitment reveals nothing and cannot be guessed from known claim values.

### 3.7 Zcash memo format

```
MEDSEC1:<commitment>          // 8 + 64 = 72 ASCII bytes, fits in a 512-byte memo
```

Nothing else is written on-chain: no IDs, names, claim values, or organization identifiers.

### 3.8 Trusted issuer key management

**Trust anchor = the backend's issuer key registry** (`issuer_keys` table), not anything inside a presentation.

| Column | Meaning |
|---|---|
| `key_id` | §3.5 |
| `organization_id` | owning clinic |
| `public_key_pem` | SPKI PEM |
| `status` | `active` \| `revoked` |
| `created_at`, `revoked_at` | |

Rules:

1. **Key creation:** `npm run keys:generate` creates one Ed25519 key pair per clinic organization in the seed. The private key is written as PKCS#8 PEM to `ISSUER_KEYS_DIR` (default `backend/keys/`, git-ignored, file mode `0600`); only the public key goes into the DB. Keys are persistent across restarts and re-seeds (the seed reuses existing key files).
2. **Signing:** the backend signs only with the `active` key of the clinic organization the logged-in clinic user belongs to. A clinic user can never sign on behalf of another organization.
3. **Verification:** the verifier looks up `payload.issuer.keyId` in the registry and requires **all** of:
   - the key exists;
   - `organization_id == payload.issuer.orgId`;
   - that organization has `type = clinic`;
   - `status = active`;
   - `signature.keyId == payload.issuer.keyId`;
   - `signature.algorithm == "Ed25519"`.
   Otherwise `ISSUER_SIGNATURE: FAIL`. A public key supplied by the client is never used.
4. **Compromise:** setting a key to `revoked` makes every credential signed with it fail verification. v1 has no rotation with grandfathering (known limitation).
5. **Publication:** `GET /api/issuers/:orgId/keys` (§4.8) exposes public keys so third parties can verify signatures offline — but offline verification cannot check grants or revocation (§6).
6. **Out of scope (v1):** HSM/KMS storage, key rotation ceremonies, an external trust registry (e.g. a Ministry of Health list of accredited clinics). In MedSec the backend operator decides which clinics are trusted.

---

## 4. Public API (frontend ↔ backend)

Legend: 🔓 public · 🔐 any authenticated role · 🏥 clinic · 🎓 student · 🏛 university

### 4.1 Health

#### `GET /api/health` 🔓

```json
{ "data": { "status": "ok", "blockchain": { "reachable": true, "mode": "zcash-testnet", "network": "testnet" } } }
```

`blockchain.reachable=false`, `mode=null` when the service is down or not configured.

### 4.2 Auth

#### `POST /api/auth/login` 🔓

Request:

```json
{ "email": "clinic@medsec.demo", "password": "••••••••" }
```

`200` → sets `medsec_session` cookie:

```json
{ "data": { "user": { "...": "User" } } }
```

`401 UNAUTHENTICATED` with the same message for unknown email and wrong password. `429 RATE_LIMITED`.

#### `POST /api/auth/logout` 🔐 → `204`

#### `GET /api/auth/me` 🔐 → `{ "data": { "user": User } }`

### 4.3 Credentials

#### `POST /api/credentials` 🏥 — issue

Request:

```json
{
  "studentEmail": "student@medsec.demo",
  "type": "MEDICAL_FITNESS_CERTIFICATE",
  "expiresAt": "2027-12-19T00:00:00.000Z",
  "claims": {
    "holderName": "Aigerim Demo",
    "dateOfBirth": "2007-03-14",
    "fitForStudy": true,
    "vaccinationsUpToDate": true,
    "physicalActivityGroup": "main"
  },
  "privateData": {
    "diagnosisCodes": ["J45.0"],
    "clinicalNotes": "Mild intermittent asthma, controlled. Synthetic record.",
    "examiningPhysician": "Dr. Demo Physician"
  }
}
```

Rules: all five claims required; `expiresAt` must be in the future and ≤ 2 years from now; `studentEmail` must belong to a `student` user (otherwise `404`).

`201` → `{ "data": { "credential": Credential } }` with `blockchain.status = "not_registered"`.

Anchoring is a separate step (§4.4) so issuance never fails because of the blockchain.

#### `GET /api/credentials` 🏥🎓

- clinic: credentials issued by **its organization**;
- student: credentials where they are the subject;
- university: `403` (universities use grants).

Query: `?status=active|expired|revoked` (optional).

`200` → `{ "data": { "credentials": Credential[] } }`

#### `GET /api/credentials/:id` 🏥🎓 → `{ "data": { "credential": Credential } }`

`404` unless caller is the issuing clinic's member or the subject student.

#### `GET /api/credentials/:id/private` 🏥🎓

Decrypted private medical data. Issuing clinic members and the subject student only. Every access is audit-logged (`PRIVATE_DATA_VIEWED`). Universities get `403` regardless of grants.

```json
{
  "data": {
    "privateData": {
      "diagnosisCodes": ["J45.0"],
      "clinicalNotes": "Mild intermittent asthma, controlled. Synthetic record.",
      "examiningPhysician": "Dr. Demo Physician"
    },
    "integrity": "PASS"
  }
}
```

`integrity` = result of recomputing `privateDataDigest` after decryption (`"PASS" | "FAIL"`).

#### `POST /api/credentials/:id/revoke` 🏥

```json
{ "reason": "ISSUED_IN_ERROR" }
```

Issuing clinic only. `200` → `{ "data": { "credential": Credential } }`. `409` if already revoked. All grants for this credential then fail verification at the `REVOCATION` check.

### 4.4 Blockchain anchoring

#### `POST /api/credentials/:id/anchor` 🏥 — register commitment on Zcash

No body (send `{}`). Issuing clinic only. Backend sends **only** `commitment` to the blockchain service (§5.2).

- `202` → `{ "data": { "blockchain": BlockchainAnchor } }` with `status: "submitted"`.
- `409` if already `submitted`/`confirmed`, if another anchor request for the same credential is in progress, or if the credential is revoked. A `failed` anchor may be retried.
- `503 BLOCKCHAIN_UNAVAILABLE` / `502 BLOCKCHAIN_ERROR` — credential stays `not_registered`/`failed`; nothing is faked.

#### `GET /api/credentials/:id/anchor` 🏥🎓 — refresh anchor status

Backend queries the blockchain service (§5.3), compares the on-chain commitment with the stored commitment, updates the DB, and returns `BlockchainAnchor`. If the on-chain memo does not match, `status` becomes `"failed"`.

### 4.5 Organizations

#### `GET /api/organizations?type=university` 🔐

```json
{ "data": { "organizations": [ { "id": "uuid", "name": "Demo Technical University", "type": "university" } ] } }
```

Used by the student UI to choose a grantee.

### 4.6 Access grants (consent)

#### `POST /api/grants` 🎓 — grant access

```json
{
  "credentialId": "uuid",
  "universityId": "uuid",
  "disclosedClaims": ["holderName", "fitForStudy", "physicalActivityGroup"],
  "durationDays": 7
}
```

Rules:
- the credential must belong to the caller (else `404`) and be `active` (else `409`);
- `universityId` must be an organization of type `university` (else `404`);
- `disclosedClaims`: unique, subset of the five public claim names, and **must include every mandatory claim** (`holderName`, `fitForStudy`) — see §2.3;
- `durationDays`: integer 1–90; resulting `expiresAt` is capped at the credential's `expiresAt`;
- `409 CONFLICT` if an active grant already exists for (credential, university).

`201` → `{ "data": { "grant": AccessGrant } }`

#### `GET /api/grants` 🎓🏛

- student: grants they created (all statuses — this is the access history);
- university: grants addressed to **its organization**.

Query: `?status=active|expired|revoked`. `200` → `{ "data": { "grants": AccessGrant[] } }`

#### `POST /api/grants/:id/revoke` 🎓

Body `{}`. Owner only. `200` → `{ "data": { "grant": AccessGrant } }`. `409` if not active. Effective immediately for every later request (§6): subsequent presentation fetches return `403` and verifications return `INVALID` (`ACCESS_GRANT: FAIL`). Data the university already received cannot be recalled (§6).

#### `GET /api/grants/:id/presentation` 🏛

Only for a member of the grantee university while the grant is `active` (the credential itself may be revoked or expired — verification will then report it); otherwise `404` (unknown/foreign grant) or `403` with code `FORBIDDEN` and message stating the grant is revoked/expired. Logged as `PRESENTATION_ACCESSED`.

`200` → `{ "data": { "presentation": Presentation } }`

### 4.7 Verification

#### `POST /api/verifications` 🏛

The university submits a presentation (normally exactly as received from §4.6). The server never trusts the submitted payload: it re-checks everything, using the **issuer key from its own registry** and the **grant / revocation state from its own DB**.

```json
{ "presentation": { "...": "Presentation" } }
```

`200` → `{ "data": { "verification": VerificationResult } }` — note that `200` is returned for `INVALID` results too; the HTTP status reflects whether the verification *ran*, `result` reflects the outcome.

Check order and definitions:

| # | Check | PASS requires |
|---|---|---|
| 1 | `ACCESS_GRANT` | `presentation.grantId` exists, grantee is the caller's organization, grant is not revoked and not expired **at this request**, and `payload.id == grant.credentialId` |
| 2 | `ISSUER_SIGNATURE` | all key-registry conditions of §3.8 and a valid Ed25519 signature over `canonical(payload)` |
| 3 | `DISCLOSURE_POLICY` | disclosed claim names == grant's `disclosedClaims` exactly (all mandatory claims included, no missing, no extras, no duplicates) |
| 4 | `DISCLOSURE_INTEGRITY` | every disclosure's digest (§3.3) equals `payload.claimDigests[name]`; values pass the claim schema (§2.3) |
| 5 | `EXPIRATION` | `now < payload.expiresAt` |
| 6 | `REVOCATION` | credential (looked up by `payload.id` in the backend DB) has no `revokedAt` |
| 7 | `BLOCKCHAIN_ANCHOR` | see table below |

The txid used for check 7 comes from the backend's own `blockchain_records` table, **not** from `presentation.anchor` (which is informational only).

`BLOCKCHAIN_ANCHOR` semantics:

| Situation | status |
|---|---|
| real mode (`zcash-testnet`/`zcash-mainnet`), on-chain commitment == `SHA-256(canonical(payload))` == stored commitment, ≥ 1 confirmation | `PASS` |
| on-chain commitment differs, tx not found, or service `mode` ≠ stored anchor `mode` | `FAIL` |
| credential never anchored | `FAIL` |
| anchor `mode = "simulation"` (even if the simulated commitment matches) | `SIMULATED` → result at best `INDETERMINATE` |
| tx submitted but 0 confirmations | `UNAVAILABLE` |
| blockchain service unreachable / timeout / not configured | `UNAVAILABLE` |

**Tamper demo:** change any disclosed value (e.g. `physicalActivityGroup: "special"` → `"main"`) → `DISCLOSURE_INTEGRITY: FAIL`; change any payload field (e.g. `expiresAt`) → `ISSUER_SIGNATURE: FAIL`; delete a disclosure → `DISCLOSURE_POLICY: FAIL`. In all cases `result: "INVALID"`.

Two kinds of bad input are distinguished:

- **Malformed envelope** (missing/extra top-level fields, wrong `format`, non-UUID `grantId`, wrong types in `signature` or `disclosures[]` entries) → `400 VALIDATION_ERROR`; nothing is recorded.
- **Bad content inside a well-formed envelope** (malformed signed payload, wrong claim value type, unknown claim name) → `200` with `result: "INVALID"` and the failing check; recorded in history. This is what tampering looks like, so it is reported as a verification outcome.

**Ordering guarantee:** the blockchain lookup (the only slow, asynchronous step) runs first; consent (`ACCESS_GRANT`) and `REVOCATION` are then evaluated from a fresh DB read in the same synchronous step that produces the result. A grant or credential revoked while a verification is in flight is therefore always observed. The blockchain service is not contacted at all if the grant is already invalid.

#### `GET /api/verifications` 🏛

Verification history of the caller's organization. `200` → `{ "data": { "verifications": VerificationResult[] } }`

Data minimization: claim values are never stored, so `verifiedClaims` is always `null` in the history. The values are only returned once, in the `POST /api/verifications` response.

### 4.8 Issuer public keys

#### `GET /api/issuers/:orgId/keys` 🔓

```json
{
  "data": {
    "organization": { "id": "uuid", "name": "Synthetic City Clinic No. 1", "type": "clinic" },
    "keys": [ { "keyId": "3fa1c0d2e4b59a71", "algorithm": "Ed25519", "publicKeyPem": "-----BEGIN PUBLIC KEY-----\n..." } ]
  }
}
```

Allows independent, offline signature verification of a presentation.

### 4.9 Audit log

#### `GET /api/audit-logs` 🔐

Scope by role:
- student: events concerning their own credentials and grants (e.g. *"Demo Technical University fetched your presentation at 10:14"*);
- clinic: events performed by **its own staff** only (issuance, revocation, private-data views, anchoring). The clinic does **not** see grants, presentation accesses or verifications — it must not learn where a student applied;
- university: events performed by their organization.

Query: `?limit=1..200` (default 50).

```json
{
  "data": {
    "events": [
      {
        "id": "uuid",
        "timestamp": "2026-12-19T10:14:00.000Z",
        "actor": { "id": "uuid", "role": "university", "organizationName": "Demo Technical University" },
        "action": "PRESENTATION_ACCESSED",
        "targetType": "grant",
        "targetId": "uuid",
        "outcome": "SUCCESS"
      }
    ]
  }
}
```

`actor` is `null` for anonymous events (e.g. `LOGIN_FAILURE` with an unknown email).

`action`: `LOGIN_SUCCESS | LOGIN_FAILURE | LOGOUT | CREDENTIAL_ISSUED | CREDENTIAL_REVOKED | PRIVATE_DATA_VIEWED | ANCHOR_REQUESTED | ANCHOR_STATUS_CHECKED | GRANT_CREATED | GRANT_REVOKED | PRESENTATION_ACCESSED | VERIFICATION_PERFORMED | ACCESS_DENIED`

`outcome`: `SUCCESS | DENIED | FAILURE`

Audit events never contain claim values, private data, passwords, tokens, or keys.

---

## 5. Blockchain service API (backend ↔ blockchain) — approved 2026-12-19

The blockchain module runs as a separate local HTTP service. It may be written in any language. The backend treats it as untrusted for authorization and only asks it to write/read a 32-byte commitment.

- **Base URL:** env `BLOCKCHAIN_SERVICE_URL` (default `http://localhost:4000`). If unset → every blockchain check is `UNAVAILABLE`.
- **Auth:** header `X-Service-Token: <BLOCKCHAIN_SERVICE_TOKEN>` (shared secret from env on both sides).
- **Timeouts:** status reads (`GET /health`, `GET /anchors/:txid`) abort after `BLOCKCHAIN_TIMEOUT_MS` (default 5 s) → `UNAVAILABLE`. `POST /anchors` aborts after `BLOCKCHAIN_ANCHOR_TIMEOUT_MS` (default 60 s), because building and broadcasting a shielded transaction can be slow.
- **Ambiguous submission timeout:** if `POST /anchors` times out, the transaction may or may not have been broadcast. The backend records nothing, answers `503 BLOCKCHAIN_UNAVAILABLE` with a message saying so, and **never retries automatically**.
- **Mode honesty:** every response carries `mode`. A simulated implementation **must** return `"simulation"`; the backend and UI display it and README must say so. The backend stores the `mode` returned by `POST /anchors` with the anchor record and treats `simulation` as `SIMULATED`, never as `PASS` (§2.8, §4.7). The backend cannot cryptographically prove that the service really talks to Zcash; this trust assumption is documented (see §6).

### 5.1 `GET /health`

```json
{ "status": "ok", "mode": "zcash-testnet", "network": "testnet", "synced": true, "blockHeight": 3123456 }
```

### 5.2 `POST /anchors`

Request:

```json
{ "commitment": "64 lowercase hex chars" }
```

The service writes memo `MEDSEC1:<commitment>` (§3.7) into a Zcash transaction and returns immediately after broadcast.

`202`:

```json
{
  "txid": "64 hex chars",
  "status": "submitted",
  "mode": "zcash-testnet",
  "network": "testnet",
  "explorerUrl": "https://... or null"
}
```

**Idempotency (RECOMMENDED, proposed in v0.4.1 — pending `feature/zcash` agreement):** a repeated `POST /anchors` with a commitment that was already broadcast should return the original `txid` (`202`) instead of broadcasting a new transaction. This makes a retry after an ambiguous timeout safe. The service should return right after broadcast, without waiting for confirmation.

Errors: `400 { "error": { "code": "INVALID_COMMITMENT", "message": "..." } }`, `503 { "error": { "code": "WALLET_UNAVAILABLE" | "INSUFFICIENT_FUNDS" | "NODE_UNAVAILABLE", "message": "..." } }`.

### 5.3 `GET /anchors/:txid`

`200`:

```json
{
  "txid": "64 hex chars",
  "status": "confirmed",
  "commitment": "64 hex chars or null",
  "confirmations": 3,
  "blockHeight": 3123456,
  "blockTime": "2026-12-19T10:03:12.000Z",
  "mode": "zcash-testnet",
  "network": "testnet",
  "explorerUrl": "https://... or null"
}
```

- `status`: `"pending" | "confirmed" | "not_found"`.
- `commitment`: parsed from the memo if it matches `^MEDSEC1:[0-9a-f]{64}$`, else `null`.
- The **backend** compares `commitment` with its stored value; the service does not decide validity.
- `txid` in the response must equal the requested txid; otherwise the backend treats the answer as `FAIL` (`TXID_MISMATCH`).
- **Evidence model:** a txid alone, or a transaction visible in an explorer, is not evidence that the expected commitment was registered. An explorer shows that a transaction exists, but not the content of a shielded memo. `PASS` requires: real mode, ≥ 1 confirmation, the commitment parsed from the memo by the service equal to SHA-256(presented payload) and to the stored commitment, the same txid, and an unchanged mode.

### 5.4 Questions for `feature/zcash`

1. Shielded memo (requires the service's viewing key to read back) vs. another anchoring method — which one is feasible this weekend? The contract above works for either as long as §5.3 can return the commitment.
2. Which wallet/tool (zcash-cli, zingo-cli, zcash-devtool, lightwalletd client…)? Testnet funds available?
3. Expected confirmation time for the demo (testnet target block time ≈ 75 s).

---

## 6. Consent, revocation, and trust semantics

**Enforcement on every protected request.** Authorization and consent are evaluated against the database on **every** request — no caching of permissions, no client-side flags:

- session validity (absolute + idle expiry) → role → object ownership/membership → grant status (`revokedAt IS NULL AND expiresAt > now`) → credential revocation.
- Applies to `GET /api/grants/:id/presentation`, `POST /api/verifications`, `GET /api/credentials/:id/anchor` and every other endpoint that touches a credential or grant.
- Grant expiry is evaluated lazily at request time (no background job is needed for correctness).

**What revocation does — and does not — do.**

| Action | Effect |
|---|---|
| Student revokes a grant | The university can no longer fetch the presentation or obtain a `VALID` result from MedSec. Takes effect on the very next request. |
| Clinic revokes a credential | All verifications of that credential return `INVALID` (`REVOCATION: FAIL`). The Zcash anchor remains on-chain (anchors are append-only); revocation status lives in the MedSec backend only in v1. |

> **Previously disclosed information cannot be remotely erased.** Once a university has fetched a presentation, it may have copied the disclosed claim values (and the signed payload). Revoking access prevents *future* access and *future* MedSec verifications; it cannot delete copies the university already holds. Because the presentation is signed, an offline check of an old copy (signature + digests only, §4.8) would still succeed — offline checks cannot see grant or revocation state. Only an online verification through MedSec reflects revocation. This is why the student is shown exactly which claims will be disclosed before granting, and why disclosure is minimized (§2.3).

**Trust assumptions.**

- The MedSec backend operator is trusted to: run the issuer key registry honestly, enforce consent, keep the AES key secret, and not alter revocation state.
- The blockchain service operator is trusted to report the `mode` and memo contents correctly; anyone with the same transaction data (and the viewing key, if shielded) can re-check an anchor independently.
- Zcash provides: tamper-evident, timestamped existence of a commitment. It does not enforce any MedSec rule.

## 7. Demo accounts (synthetic, local seed only)

| Email | Role | Organization |
|---|---|---|
| `clinic@medsec.demo` | clinic | Synthetic City Clinic No. 1 |
| `student@medsec.demo` | student | — |
| `student2@medsec.demo` | student | — |
| `university@medsec.demo` | university | Demo Technical University |
| `university2@medsec.demo` | university | Other Demo University (used for the "unauthorized university" test) |

The demo password is set by `SEED_DEMO_PASSWORD` in the local `.env` (see `backend/.env.example`). No real persons or medical records.

---

## 8. Demo flow mapped to endpoints

| # | Demo step | Calls |
|---|---|---|
| 1 | Clinic issues a signed credential | `POST /api/auth/login` (clinic) → `POST /api/credentials` |
| 2 | Commitment registered using Zcash | `POST /api/credentials/:id/anchor` → `GET /api/credentials/:id/anchor` until `confirmed` |
| 3 | Student grants access to a university | login (student) → `GET /api/organizations?type=university` → `POST /api/grants` |
| 4 | University verifies the credential | login (university) → `GET /api/grants` → `GET /api/grants/:id/presentation` → `POST /api/verifications` → `VALID` |
| 5 | Private medical info remains hidden | presentation contains only disclosed claims; `GET /api/credentials/:id/private` as university → `403` |
| 6 | Altered credential rejected | edit a disclosure value in the presentation → `POST /api/verifications` → `INVALID` |
| 7 | Student revokes access | login (student) → `POST /api/grants/:id/revoke` → university `GET /api/grants/:id/presentation` → `403`, `POST /api/verifications` → `INVALID` (`ACCESS_GRANT: FAIL`) |

---

## 9. Changelog

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-19 | Initial draft for team review |
| 0.2 | 2026-12-19 | Team approval. Added: exact canonical JSON rules + test vector (§3.1), trusted issuer key registry (§3.8), mandatory-claim disclosure policy and `DISCLOSURE_POLICY` check (§2.3, §4.7), `SIMULATED` check status — simulation can never be `VALID` (§2.5, §2.8), Origin validation and hardened session cookie (§1.3), consent/revocation semantics and non-erasure of disclosed data (§6) |
| 0.3 | 2026-12-19 | Clarified: verification history never contains claim values (§4.7); presentations are served for revoked/expired credentials so verification can report the reason (§4.6). No breaking changes. |
| 0.4 | 2026-12-19 | Security review: revocation during in-flight verification is observed (§4.7 ordering guarantee); concurrent anchor requests → 409 (§4.4); clinic audit scope narrowed to its own staff's actions (§4.9); txid binding (§5.3); 400 vs INVALID distinction for presentations (§4.7); 415 for bad charset/encoding; revoke response shapes spelled out. |
| 0.4.1 | 2026-12-19 | Non-breaking: separate anchor-submit timeout (60 s) and ambiguous-timeout semantics (§5); recommended idempotent `POST /anchors` (pending feature/zcash agreement); evidence model for blockchain checks (§5.3). No request/response shape changes. |

/**
 * SQLite schema. Timestamps are ISO 8601 UTC strings (lexicographically sortable).
 * JSON columns hold canonical JSON produced by the backend.
 */
export const SCHEMA_SQL = /* sql */ `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS organizations (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  type        TEXT NOT NULL CHECK (type IN ('clinic', 'university')),
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id               TEXT PRIMARY KEY,
  email            TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash    TEXT NOT NULL,
  display_name     TEXT NOT NULL,
  role             TEXT NOT NULL CHECK (role IN ('clinic', 'student', 'university')),
  organization_id  TEXT REFERENCES organizations(id),
  created_at       TEXT NOT NULL,
  -- students never belong to an organization; clinic/university staff always do
  CHECK ((role = 'student' AND organization_id IS NULL) OR (role <> 'student' AND organization_id IS NOT NULL))
);

-- Only SHA-256(token) is stored: a leaked database does not yield usable sessions.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash    TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL,
  expires_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- Trusted issuer key registry (docs/api.md §3.8). Private keys live in files, never here.
CREATE TABLE IF NOT EXISTS issuer_keys (
  key_id           TEXT PRIMARY KEY,
  organization_id  TEXT NOT NULL REFERENCES organizations(id),
  public_key_pem   TEXT NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('active', 'revoked')),
  created_at       TEXT NOT NULL,
  revoked_at       TEXT
);

-- Public (minimal-disclosure) part of a credential + everything needed to re-verify it.
CREATE TABLE IF NOT EXISTS credentials (
  id                 TEXT PRIMARY KEY,
  type               TEXT NOT NULL,
  issuer_org_id      TEXT NOT NULL REFERENCES organizations(id),
  issued_by_user_id  TEXT NOT NULL REFERENCES users(id),
  student_id         TEXT NOT NULL REFERENCES users(id),
  issued_at          TEXT NOT NULL,
  expires_at         TEXT NOT NULL,
  revoked_at         TEXT,
  revocation_reason  TEXT CHECK (revocation_reason IN ('ISSUED_IN_ERROR', 'SUPERSEDED', 'STATUS_CHANGED', 'OTHER')),
  claims_json        TEXT NOT NULL,  -- { claimName: value }
  claim_salts_json   TEXT NOT NULL,  -- { claimName: salt }
  payload_json       TEXT NOT NULL,  -- canonical signed payload (§3.2)
  signature          TEXT NOT NULL,  -- base64url Ed25519
  key_id             TEXT NOT NULL REFERENCES issuer_keys(key_id),
  commitment         TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS idx_credentials_student ON credentials(student_id);
CREATE INDEX IF NOT EXISTS idx_credentials_issuer ON credentials(issuer_org_id);

-- Private clinical data, AES-256-GCM encrypted, kept in a separate table.
CREATE TABLE IF NOT EXISTS private_medical_data (
  credential_id  TEXT PRIMARY KEY REFERENCES credentials(id),
  ciphertext     TEXT NOT NULL,
  iv             TEXT NOT NULL,
  auth_tag       TEXT NOT NULL,
  created_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS access_grants (
  id                     TEXT PRIMARY KEY,
  credential_id          TEXT NOT NULL REFERENCES credentials(id),
  student_id             TEXT NOT NULL REFERENCES users(id),
  university_org_id      TEXT NOT NULL REFERENCES organizations(id),
  disclosed_claims_json  TEXT NOT NULL,
  created_at             TEXT NOT NULL,
  expires_at             TEXT NOT NULL,
  revoked_at             TEXT
);
CREATE INDEX IF NOT EXISTS idx_grants_credential_university ON access_grants(credential_id, university_org_id);
CREATE INDEX IF NOT EXISTS idx_grants_university ON access_grants(university_org_id);

-- One anchor record per credential (a failed anchor may be retried → row updated).
CREATE TABLE IF NOT EXISTS blockchain_records (
  credential_id    TEXT PRIMARY KEY REFERENCES credentials(id),
  commitment       TEXT NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('submitted', 'confirmed', 'failed')),
  mode             TEXT,
  network          TEXT,
  txid             TEXT,
  confirmations    INTEGER,
  block_height     INTEGER,
  block_time       TEXT,
  explorer_url     TEXT,
  error_code       TEXT,
  requested_at     TEXT NOT NULL,
  last_checked_at  TEXT
);

-- Verification results. Claim values are NOT stored (data minimization).
CREATE TABLE IF NOT EXISTS verifications (
  id                   TEXT PRIMARY KEY,
  grant_id             TEXT REFERENCES access_grants(id),
  credential_id        TEXT,
  university_org_id    TEXT NOT NULL REFERENCES organizations(id),
  verified_by_user_id  TEXT NOT NULL REFERENCES users(id),
  result               TEXT NOT NULL CHECK (result IN ('VALID', 'INVALID', 'INDETERMINATE')),
  checks_json          TEXT NOT NULL,
  blockchain_json      TEXT,
  verified_at          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_verifications_university ON verifications(university_org_id);

-- Audit log. Never contains claim values, private data, passwords, tokens or keys.
CREATE TABLE IF NOT EXISTS audit_logs (
  id                  TEXT PRIMARY KEY,
  timestamp           TEXT NOT NULL,
  actor_user_id       TEXT,
  actor_role          TEXT,
  actor_org_id        TEXT,
  action              TEXT NOT NULL,
  target_type         TEXT,
  target_id           TEXT,
  outcome             TEXT NOT NULL CHECK (outcome IN ('SUCCESS', 'DENIED', 'FAILURE')),
  subject_student_id  TEXT,  -- lets a student see events about their data
  issuer_org_id       TEXT   -- lets a clinic see events about credentials it issued
);
CREATE INDEX IF NOT EXISTS idx_audit_student ON audit_logs(subject_student_id);
CREATE INDEX IF NOT EXISTS idx_audit_issuer ON audit_logs(issuer_org_id);
CREATE INDEX IF NOT EXISTS idx_audit_actor_org ON audit_logs(actor_org_id);
`;

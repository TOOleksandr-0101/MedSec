import { randomUUID } from "node:crypto";
import { decryptJson, encryptJson } from "../crypto/encryption.js";
import {
  claimDigest,
  credentialCommitment,
  hexEquals,
  newSalt,
  privateDataDigest,
  randomBase64Url,
} from "../crypto/hashing.js";
import { signPayload } from "../crypto/signing.js";
import { getAll, getOne, run, transaction, type DB } from "../db/database.js";
import { AppError, conflict, notFound } from "../errors.js";
import { CLAIM_NAMES, CREDENTIAL_TYPE, type Claims, type PrivateData } from "../schemas.js";
import type { AppDeps, AuthUser } from "../types.js";
import { audit } from "./audit.js";
import { loadSigningKey } from "./issuer-keys.js";
import { getOrganization } from "./users.js";

export const MAX_CREDENTIAL_VALIDITY_MS = 2 * 365 * 24 * 60 * 60 * 1000;

/** Signed payload, docs/api.md §3.2. */
export interface SignedPayload {
  v: 1;
  id: string;
  type: typeof CREDENTIAL_TYPE;
  issuer: { orgId: string; keyId: string };
  subject: string;
  issuedAt: string;
  expiresAt: string;
  claimDigests: Record<string, string>;
  privateDataDigest: string;
  nonce: string;
}

export interface CredentialRow {
  id: string;
  type: string;
  issuer_org_id: string;
  student_id: string;
  student_name: string;
  issued_at: string;
  expires_at: string;
  revoked_at: string | null;
  revocation_reason: string | null;
  claims_json: string;
  claim_salts_json: string;
  payload_json: string;
  signature: string;
  key_id: string;
  commitment: string;
}

export interface BlockchainRow {
  credential_id: string;
  commitment: string;
  status: "submitted" | "confirmed" | "failed";
  mode: string | null;
  network: string | null;
  txid: string | null;
  confirmations: number | null;
  block_height: number | null;
  block_time: string | null;
  explorer_url: string | null;
  error_code: string | null;
  requested_at: string;
  last_checked_at: string | null;
}

export type CredentialStatus = "active" | "expired" | "revoked";

export function deriveStatus(revokedAt: string | null, expiresAt: string, now: Date): CredentialStatus {
  if (revokedAt) return "revoked";
  return now >= new Date(expiresAt) ? "expired" : "active";
}

const CREDENTIAL_SELECT = `
  SELECT c.id, c.type, c.issuer_org_id, c.student_id, u.display_name AS student_name, c.issued_at, c.expires_at,
         c.revoked_at, c.revocation_reason, c.claims_json, c.claim_salts_json, c.payload_json, c.signature,
         c.key_id, c.commitment
    FROM credentials c JOIN users u ON u.id = c.student_id`;

export function getCredentialRow(db: DB, id: string): CredentialRow | undefined {
  return getOne<CredentialRow>(db, `${CREDENTIAL_SELECT} WHERE c.id = $id`, { id });
}

export function getBlockchainRow(db: DB, credentialId: string): BlockchainRow | undefined {
  return getOne<BlockchainRow>(db, "SELECT * FROM blockchain_records WHERE credential_id = $id", { id: credentialId });
}

/** BlockchainAnchor shape, docs/api.md §2.5. */
export function serializeAnchor(row: BlockchainRow | undefined) {
  if (!row) {
    return {
      status: "not_registered" as const,
      mode: null,
      network: null,
      txid: null,
      confirmations: null,
      blockHeight: null,
      blockTime: null,
      requestedAt: null,
      lastCheckedAt: null,
      explorerUrl: null,
    };
  }
  return {
    status: row.status,
    mode: row.mode,
    network: row.network,
    txid: row.txid,
    confirmations: row.confirmations,
    blockHeight: row.block_height,
    blockTime: row.block_time,
    requestedAt: row.requested_at,
    lastCheckedAt: row.last_checked_at,
    // Simulated anchors must not look like real on-chain transactions (§2.5).
    explorerUrl: row.mode === "simulation" ? null : row.explorer_url,
  };
}

/** Full credential view (issuing clinic and owning student only), docs/api.md §2.4. */
export function serializeCredential(db: DB, row: CredentialRow, now: Date) {
  return {
    id: row.id,
    type: row.type,
    status: deriveStatus(row.revoked_at, row.expires_at, now),
    issuer: getOrganization(db, row.issuer_org_id),
    student: { id: row.student_id, displayName: row.student_name },
    issuedAt: row.issued_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    revocationReason: row.revocation_reason,
    claims: JSON.parse(row.claims_json) as Claims,
    commitment: row.commitment,
    signature: { algorithm: "Ed25519" as const, keyId: row.key_id, value: row.signature },
    blockchain: serializeAnchor(getBlockchainRow(db, row.id)),
    hasPrivateData: true,
  };
}

/**
 * Object-level access control: a clinic user may see credentials issued by THEIR organization,
 * a student only their OWN credentials. Anything else is reported as "not found" so the
 * existence of other people's credentials is not revealed.
 */
export function getCredentialForViewer(db: DB, id: string, user: AuthUser): CredentialRow {
  const row = getCredentialRow(db, id);
  const allowed =
    row &&
    ((user.role === "clinic" && row.issuer_org_id === user.organizationId) ||
      (user.role === "student" && row.student_id === user.id));
  if (!row || !allowed) throw notFound("Credential");
  return row;
}

export interface IssueInput {
  studentEmail: string;
  expiresAt: string;
  claims: Claims;
  privateData: PrivateData;
}

export function issueCredential(deps: AppDeps, user: AuthUser, input: IssueInput) {
  const { db, clock, config } = deps;
  const orgId = user.organizationId!;
  const now = clock();

  const student = getOne<{ id: string }>(db, "SELECT id FROM users WHERE email = $e AND role = 'student'", {
    e: input.studentEmail,
  });
  if (!student) throw notFound("Student");

  const expiresAt = new Date(input.expiresAt);
  if (expiresAt <= now || expiresAt.getTime() - now.getTime() > MAX_CREDENTIAL_VALIDITY_MS) {
    throw new AppError("VALIDATION_ERROR", "expiresAt must be in the future and at most 2 years from now.", [
      { path: "expiresAt", message: "Out of allowed range" },
    ]);
  }

  const { keyId, privateKeyPem } = loadSigningKey(db, config.issuerKeysDir, orgId);
  const id = randomUUID();

  // Selective disclosure: one fresh salt per claim, digest = SHA-256(canonical([salt, name, value])).
  const salts: Record<string, string> = {};
  const claimDigests: Record<string, string> = {};
  for (const name of CLAIM_NAMES) {
    salts[name] = newSalt();
    claimDigests[name] = claimDigest(salts[name], name, input.claims[name]);
  }

  // Bind the encrypted clinical record to the signature without revealing it.
  const privateSalt = newSalt();
  const payload: SignedPayload = {
    v: 1,
    id,
    type: CREDENTIAL_TYPE,
    issuer: { orgId, keyId },
    subject: student.id,
    issuedAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    claimDigests,
    privateDataDigest: privateDataDigest(privateSalt, input.privateData),
    nonce: randomBase64Url(32),
  };
  const signature = signPayload(payload, privateKeyPem);
  const commitment = credentialCommitment(payload);
  const encrypted = encryptJson(config.dataEncryptionKey, { salt: privateSalt, data: input.privateData }, id);

  transaction(db, () => {
    run(
      db,
      `INSERT INTO credentials (id, type, issuer_org_id, issued_by_user_id, student_id, issued_at, expires_at,
                                claims_json, claim_salts_json, payload_json, signature, key_id, commitment)
       VALUES ($id, $type, $org, $by, $student, $issued, $expires, $claims, $salts, $payload, $sig, $key, $commitment)`,
      {
        id,
        type: CREDENTIAL_TYPE,
        org: orgId,
        by: user.id,
        student: student.id,
        issued: payload.issuedAt,
        expires: payload.expiresAt,
        claims: JSON.stringify(input.claims),
        salts: JSON.stringify(salts),
        payload: JSON.stringify(payload),
        sig: signature,
        key: keyId,
        commitment,
      },
    );
    run(
      db,
      `INSERT INTO private_medical_data (credential_id, ciphertext, iv, auth_tag, created_at)
       VALUES ($id, $ct, $iv, $tag, $now)`,
      { id, ct: encrypted.ciphertext, iv: encrypted.iv, tag: encrypted.authTag, now: payload.issuedAt },
    );
    audit(db, clock, {
      actor: user,
      action: "CREDENTIAL_ISSUED",
      outcome: "SUCCESS",
      targetType: "credential",
      targetId: id,
      subjectStudentId: student.id,
      issuerOrgId: orgId,
    });
  });

  return serializeCredential(db, getCredentialRow(db, id)!, now);
}

export function listCredentials(db: DB, user: AuthUser, now: Date, status?: CredentialStatus) {
  const rows =
    user.role === "clinic"
      ? getAll<CredentialRow>(db, `${CREDENTIAL_SELECT} WHERE c.issuer_org_id = $org ORDER BY c.issued_at DESC`, {
          org: user.organizationId!,
        })
      : getAll<CredentialRow>(db, `${CREDENTIAL_SELECT} WHERE c.student_id = $me ORDER BY c.issued_at DESC`, {
          me: user.id,
        });
  return rows
    .filter((r) => !status || deriveStatus(r.revoked_at, r.expires_at, now) === status)
    .map((r) => serializeCredential(db, r, now));
}

/** Decrypt private medical data (issuing clinic / owning student only) and check its integrity. */
export function readPrivateData(deps: AppDeps, user: AuthUser, credentialId: string) {
  const { db, clock, config } = deps;
  const row = getCredentialForViewer(db, credentialId, user);
  const blob = getOne<{ ciphertext: string; iv: string; auth_tag: string }>(
    db,
    "SELECT ciphertext, iv, auth_tag FROM private_medical_data WHERE credential_id = $id",
    { id: row.id },
  );
  if (!blob) throw notFound("Private data");

  let privateData: PrivateData | null = null;
  let integrity: "PASS" | "FAIL" = "FAIL";
  try {
    const plain = decryptJson<{ salt: string; data: PrivateData }>(
      config.dataEncryptionKey,
      { ciphertext: blob.ciphertext, iv: blob.iv, authTag: blob.auth_tag },
      row.id,
    );
    const payload = JSON.parse(row.payload_json) as SignedPayload;
    if (hexEquals(privateDataDigest(plain.salt, plain.data), payload.privateDataDigest)) {
      privateData = plain.data;
      integrity = "PASS";
    }
  } catch {
    // Tampered ciphertext / wrong key: never return partially decrypted data.
  }

  audit(db, clock, {
    actor: user,
    action: "PRIVATE_DATA_VIEWED",
    outcome: integrity === "PASS" ? "SUCCESS" : "FAILURE",
    targetType: "credential",
    targetId: row.id,
    subjectStudentId: row.student_id,
    issuerOrgId: row.issuer_org_id,
  });
  return { privateData, integrity };
}

export function revokeCredential(deps: AppDeps, user: AuthUser, credentialId: string, reason: string) {
  const { db, clock } = deps;
  const row = getCredentialForViewer(db, credentialId, user); // clinic of the issuing org only (route enforces role)
  if (row.revoked_at) throw conflict("Credential is already revoked.");
  const now = clock();
  transaction(db, () => {
    run(db, "UPDATE credentials SET revoked_at = $now, revocation_reason = $reason WHERE id = $id", {
      now: now.toISOString(),
      reason,
      id: row.id,
    });
    audit(db, clock, {
      actor: user,
      action: "CREDENTIAL_REVOKED",
      outcome: "SUCCESS",
      targetType: "credential",
      targetId: row.id,
      subjectStudentId: row.student_id,
      issuerOrgId: row.issuer_org_id,
    });
  });
  return serializeCredential(db, getCredentialRow(db, row.id)!, now);
}

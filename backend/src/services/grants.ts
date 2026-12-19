import { randomUUID } from "node:crypto";
import { getAll, getOne, run, transaction, type DB } from "../db/database.js";
import { conflict, forbidden, notFound } from "../errors.js";
import type { ClaimName } from "../schemas.js";
import type { AppDeps, AuthUser } from "../types.js";
import { audit } from "./audit.js";
import { getBlockchainRow, getCredentialForViewer, getCredentialRow, deriveStatus } from "./credentials.js";
import { getOrganization } from "./users.js";

/**
 * Consent management (docs/api.md §4.6, §6).
 * Grant status is derived from the DB at request time on every call — revocation and
 * expiry take effect immediately, with no caching and no background job.
 */

export interface GrantRow {
  id: string;
  credential_id: string;
  credential_type: string;
  student_id: string;
  student_name: string;
  university_org_id: string;
  disclosed_claims_json: string;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
}

const GRANT_SELECT = `
  SELECT g.id, g.credential_id, c.type AS credential_type, g.student_id, u.display_name AS student_name,
         g.university_org_id, g.disclosed_claims_json, g.created_at, g.expires_at, g.revoked_at
    FROM access_grants g
    JOIN credentials c ON c.id = g.credential_id
    JOIN users u ON u.id = g.student_id`;

export function getGrantRow(db: DB, id: string): GrantRow | undefined {
  return getOne<GrantRow>(db, `${GRANT_SELECT} WHERE g.id = $id`, { id });
}

export function isGrantActive(g: { revoked_at: string | null; expires_at: string }, now: Date): boolean {
  return deriveStatus(g.revoked_at, g.expires_at, now) === "active";
}

export function serializeGrant(db: DB, g: GrantRow, now: Date) {
  return {
    id: g.id,
    credentialId: g.credential_id,
    credentialType: g.credential_type,
    student: { id: g.student_id, displayName: g.student_name },
    university: getOrganization(db, g.university_org_id),
    disclosedClaims: JSON.parse(g.disclosed_claims_json) as ClaimName[],
    status: deriveStatus(g.revoked_at, g.expires_at, now),
    createdAt: g.created_at,
    expiresAt: g.expires_at,
    revokedAt: g.revoked_at,
  };
}

export interface CreateGrantInput {
  credentialId: string;
  universityId: string;
  disclosedClaims: ClaimName[];
  durationDays: number;
}

export function createGrant(deps: AppDeps, user: AuthUser, input: CreateGrantInput) {
  const { db, clock } = deps;
  const now = clock();
  const cred = getCredentialForViewer(db, input.credentialId, user); // own credential or 404
  if (deriveStatus(cred.revoked_at, cred.expires_at, now) !== "active") {
    throw conflict("Only active credentials can be shared.");
  }
  const university = getOrganization(db, input.universityId);
  if (!university || university.type !== "university") throw notFound("University");

  // Grant never outlives the credential.
  const requested = now.getTime() + input.durationDays * 24 * 60 * 60 * 1000;
  const expiresAt = new Date(Math.min(requested, new Date(cred.expires_at).getTime())).toISOString();
  // Store claims in canonical order for stable comparisons.
  const disclosed = [...input.disclosedClaims].sort();
  const id = randomUUID();

  transaction(db, () => {
    // Duplicate-active check inside the write transaction (BEGIN IMMEDIATE) → no race.
    const active = getOne<{ id: string }>(
      db,
      `SELECT id FROM access_grants
        WHERE credential_id = $c AND university_org_id = $u AND revoked_at IS NULL AND expires_at > $now`,
      { c: cred.id, u: university.id, now: now.toISOString() },
    );
    if (active) throw conflict("An active grant for this credential and university already exists.");
    run(
      db,
      `INSERT INTO access_grants (id, credential_id, student_id, university_org_id, disclosed_claims_json, created_at, expires_at)
       VALUES ($id, $c, $s, $u, $claims, $now, $exp)`,
      {
        id,
        c: cred.id,
        s: user.id,
        u: university.id,
        claims: JSON.stringify(disclosed),
        now: now.toISOString(),
        exp: expiresAt,
      },
    );
    audit(db, clock, {
      actor: user,
      action: "GRANT_CREATED",
      outcome: "SUCCESS",
      targetType: "grant",
      targetId: id,
      subjectStudentId: user.id,
      issuerOrgId: cred.issuer_org_id,
    });
  });
  return serializeGrant(db, getGrantRow(db, id)!, now);
}

export function listGrants(db: DB, user: AuthUser, now: Date, status?: "active" | "expired" | "revoked") {
  const rows =
    user.role === "student"
      ? getAll<GrantRow>(db, `${GRANT_SELECT} WHERE g.student_id = $me ORDER BY g.created_at DESC`, { me: user.id })
      : getAll<GrantRow>(db, `${GRANT_SELECT} WHERE g.university_org_id = $org ORDER BY g.created_at DESC`, {
          org: user.organizationId!,
        });
  return rows
    .map((g) => serializeGrant(db, g, now))
    .filter((g) => !status || g.status === status);
}

export function revokeGrant(deps: AppDeps, user: AuthUser, grantId: string) {
  const { db, clock } = deps;
  const now = clock();
  const g = getGrantRow(db, grantId);
  if (!g || g.student_id !== user.id) throw notFound("Grant");
  if (!isGrantActive(g, now)) throw conflict("Grant is not active.");
  const cred = getCredentialRow(db, g.credential_id)!;
  transaction(db, () => {
    run(db, "UPDATE access_grants SET revoked_at = $now WHERE id = $id", { now: now.toISOString(), id: g.id });
    audit(db, clock, {
      actor: user,
      action: "GRANT_REVOKED",
      outcome: "SUCCESS",
      targetType: "grant",
      targetId: g.id,
      subjectStudentId: user.id,
      issuerOrgId: cred.issuer_org_id,
    });
  });
  return serializeGrant(db, getGrantRow(db, g.id)!, now);
}

/**
 * Build the presentation for a university (docs/api.md §2.7).
 * Contains ONLY the claims the student chose to disclose; private data is never included.
 */
export function getPresentation(deps: AppDeps, user: AuthUser, grantId: string) {
  const { db, clock } = deps;
  const now = clock();
  const g = getGrantRow(db, grantId);
  if (!g || g.university_org_id !== user.organizationId) throw notFound("Grant");
  const cred = getCredentialRow(db, g.credential_id)!;
  const auditBase = {
    actor: user,
    targetType: "grant" as const,
    targetId: g.id,
    subjectStudentId: g.student_id,
    issuerOrgId: cred.issuer_org_id,
  };
  if (!isGrantActive(g, now)) {
    audit(db, clock, { ...auditBase, action: "ACCESS_DENIED", outcome: "DENIED" });
    throw forbidden(g.revoked_at ? "Access grant has been revoked by the student." : "Access grant has expired.");
  }

  const claims = JSON.parse(cred.claims_json) as Record<string, unknown>;
  const salts = JSON.parse(cred.claim_salts_json) as Record<string, string>;
  const disclosed = JSON.parse(g.disclosed_claims_json) as ClaimName[];
  const anchor = getBlockchainRow(db, cred.id);

  audit(db, clock, { ...auditBase, action: "PRESENTATION_ACCESSED", outcome: "SUCCESS" });
  return {
    format: "medsec-presentation-v1" as const,
    grantId: g.id,
    credential: {
      payload: JSON.parse(cred.payload_json) as Record<string, unknown>,
      signature: { algorithm: "Ed25519", keyId: cred.key_id, value: cred.signature },
    },
    disclosures: disclosed.map((name) => ({ name, value: claims[name], salt: salts[name]! })),
    anchor: { network: anchor?.network ?? null, txid: anchor?.txid ?? null },
  };
}

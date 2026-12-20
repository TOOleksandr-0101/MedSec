import { randomUUID } from "node:crypto";
import { z } from "zod";
import { claimDigest, credentialCommitment, hexEquals } from "../crypto/hashing.js";
import { verifyPayloadSignature } from "../crypto/signing.js";
import { getAll, run } from "../db/database.js";
import {
  CLAIM_NAMES,
  claimValueSchemas,
  CREDENTIAL_TYPE,
  MANDATORY_CLAIMS,
  type ClaimName,
  type Presentation,
} from "../schemas.js";
import type { AppDeps, AuthUser } from "../types.js";
import { evaluateOnChain, saveEvaluation } from "./anchoring.js";
import { audit } from "./audit.js";
import { BlockchainServiceError, BlockchainUnavailableError, type AnchorStatusResult } from "./blockchain-client.js";
import { getBlockchainRow, getCredentialRow, type CredentialRow } from "./credentials.js";
import { getGrantRow, isGrantActive, type GrantRow } from "./grants.js";

/**
 * Credential verification (docs/api.md §2.8, §4.7).
 *
 * Nothing in the submitted presentation is trusted:
 *  - issuer public key   → backend key registry (never from the client)
 *  - grant + revocation  → backend database, evaluated now
 *  - anchor txid         → backend blockchain_records (presentation.anchor is ignored)
 */

export type CheckName =
  | "ACCESS_GRANT"
  | "ISSUER_SIGNATURE"
  | "DISCLOSURE_POLICY"
  | "DISCLOSURE_INTEGRITY"
  | "EXPIRATION"
  | "REVOCATION"
  | "BLOCKCHAIN_ANCHOR";
export type CheckStatus = "PASS" | "FAIL" | "UNAVAILABLE" | "SIMULATED" | "SKIPPED";
export interface Check {
  name: CheckName;
  status: CheckStatus;
  detail: string;
}
export type VerificationOutcome = "VALID" | "INVALID" | "INDETERMINATE";

const CHECK_ORDER: CheckName[] = [
  "ACCESS_GRANT",
  "ISSUER_SIGNATURE",
  "DISCLOSURE_POLICY",
  "DISCLOSURE_INTEGRITY",
  "EXPIRATION",
  "REVOCATION",
  "BLOCKCHAIN_ANCHOR",
];

const hex64 = z.string().regex(/^[0-9a-f]{64}$/);
/** Strict structure of the signed payload (§3.2). Used for reading only — the signature is checked over the original object. */
const signedPayloadSchema = z
  .object({
    v: z.literal(1),
    id: z.uuid(),
    type: z.literal(CREDENTIAL_TYPE),
    issuer: z.object({ orgId: z.uuid(), keyId: z.string().regex(/^[0-9a-f]{16}$/) }).strict(),
    subject: z.uuid(),
    issuedAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
    claimDigests: z.record(z.enum(CLAIM_NAMES), hex64),
    privateDataDigest: hex64,
    nonce: z.string().min(1).max(64),
  })
  .strict();

/** Result rules (§2.8): any FAIL → INVALID; else any UNAVAILABLE/SIMULATED → INDETERMINATE; else VALID. */
export function overallResult(checks: Check[]): VerificationOutcome {
  if (checks.some((c) => c.status === "FAIL")) return "INVALID";
  if (checks.some((c) => c.status === "UNAVAILABLE" || c.status === "SIMULATED" || c.status === "SKIPPED")) {
    return "INDETERMINATE";
  }
  return "VALID";
}

function checkAccessGrant(user: AuthUser, grant: GrantRow | undefined, payloadId: unknown, now: Date): Check {
  const name = "ACCESS_GRANT";
  // Unknown grant and another university's grant look identical (no existence oracle).
  if (!grant || grant.university_org_id !== user.organizationId) {
    return { name, status: "FAIL", detail: "No access grant exists for this university" };
  }
  if (grant.revoked_at) return { name, status: "FAIL", detail: "Access grant was revoked by the student" };
  if (!isGrantActive(grant, now)) return { name, status: "FAIL", detail: "Access grant has expired" };
  if (payloadId !== grant.credential_id) {
    return { name, status: "FAIL", detail: "Presented credential is not the one covered by this grant" };
  }
  return { name, status: "PASS", detail: `Active grant until ${grant.expires_at}` };
}

function checkSignature(deps: AppDeps, p: Presentation, parsed: z.infer<typeof signedPayloadSchema> | null): Check {
  const name = "ISSUER_SIGNATURE";
  if (!parsed) return { name, status: "FAIL", detail: "Signed payload is malformed" };
  const sig = p.credential.signature;
  if (sig.algorithm !== "Ed25519") return { name, status: "FAIL", detail: "Unsupported signature algorithm" };
  if (sig.keyId !== parsed.issuer.keyId) return { name, status: "FAIL", detail: "Signature keyId does not match payload issuer" };

  const key = deps.db
    .prepare(
      `SELECT k.organization_id, k.public_key_pem, k.status, o.type AS org_type
         FROM issuer_keys k JOIN organizations o ON o.id = k.organization_id WHERE k.key_id = $k`,
    )
    .get({ k: parsed.issuer.keyId }) as
    | { organization_id: string; public_key_pem: string; status: string; org_type: string }
    | undefined;
  if (!key) return { name, status: "FAIL", detail: "Issuer key is not in the trusted registry" };
  if (key.organization_id !== parsed.issuer.orgId) return { name, status: "FAIL", detail: "Issuer key belongs to another organization" };
  if (key.org_type !== "clinic") return { name, status: "FAIL", detail: "Issuer is not a clinic" };
  if (key.status !== "active") return { name, status: "FAIL", detail: "Issuer key has been revoked" };
  // Verify over the ORIGINAL submitted payload object, exactly as received.
  if (!verifyPayloadSignature(p.credential.payload, sig.value, key.public_key_pem)) {
    return { name, status: "FAIL", detail: "Signature is invalid — the credential was altered or forged" };
  }
  return { name, status: "PASS", detail: `Ed25519 signature valid for trusted key ${parsed.issuer.keyId}` };
}

function checkDisclosurePolicy(p: Presentation, grant: GrantRow): Check {
  const name = "DISCLOSURE_POLICY";
  const granted = new Set(JSON.parse(grant.disclosed_claims_json) as string[]);
  const presented = p.disclosures.map((d) => d.name);
  const presentedSet = new Set(presented);
  if (presentedSet.size !== presented.length) return { name, status: "FAIL", detail: "A claim is disclosed more than once" };
  const extra = presented.filter((n) => !granted.has(n));
  if (extra.length) return { name, status: "FAIL", detail: `Claims not covered by the grant: ${extra.join(", ")}` };
  const missing = [...new Set([...granted, ...MANDATORY_CLAIMS])].filter((n) => !presentedSet.has(n));
  if (missing.length) return { name, status: "FAIL", detail: `Missing required claims: ${missing.join(", ")}` };
  return { name, status: "PASS", detail: "All mandatory and granted claims present, no extras" };
}

function checkDisclosureIntegrity(p: Presentation, parsed: z.infer<typeof signedPayloadSchema> | null): Check {
  const name = "DISCLOSURE_INTEGRITY";
  if (!parsed) return { name, status: "FAIL", detail: "Signed payload is malformed" };
  for (const d of p.disclosures) {
    if (!(CLAIM_NAMES as readonly string[]).includes(d.name)) {
      return { name, status: "FAIL", detail: `Unknown claim: ${d.name}` };
    }
    const claim = d.name as ClaimName;
    if (!claimValueSchemas[claim].safeParse(d.value).success) {
      return { name, status: "FAIL", detail: `Claim ${claim} has an invalid value` };
    }
    let digest: string;
    try {
      digest = claimDigest(d.salt, claim, d.value);
    } catch {
      return { name, status: "FAIL", detail: `Claim ${claim} cannot be hashed` };
    }
    const expected = parsed.claimDigests[claim];
    if (!expected || !hexEquals(digest, expected)) {
      return { name, status: "FAIL", detail: `Claim ${claim} does not match the signed digest — value was altered` };
    }
  }
  return {
    name,
    status: "PASS",
    detail: `${p.disclosures.length} of ${p.disclosures.length} disclosed claims match signed digests`,
  };
}

async function checkAnchor(
  deps: AppDeps,
  p: Presentation,
  cred: CredentialRow,
  now: Date,
): Promise<{ check: Check; blockchain: Record<string, unknown> | null }> {
  const name = "BLOCKCHAIN_ANCHOR";
  const record = getBlockchainRow(deps.db, cred.id);
  if (!record || !record.txid) {
    return { check: { name, status: "FAIL", detail: "Credential commitment was never registered on a blockchain" }, blockchain: null };
  }
  const summary = () => {
    const r = getBlockchainRow(deps.db, cred.id)!;
    return { mode: r.mode, network: r.network, txid: r.txid, confirmations: r.confirmations };
  };

  let expected: string;
  try {
    expected = credentialCommitment(p.credential.payload);
  } catch {
    return { check: { name, status: "FAIL", detail: "Presented payload cannot be hashed" }, blockchain: summary() };
  }
  if (!hexEquals(expected, record.commitment)) {
    return {
      check: { name, status: "FAIL", detail: "Presented payload does not match the registered commitment" },
      blockchain: summary(),
    };
  }

  let result: AnchorStatusResult;
  try {
    result = await deps.blockchain.getAnchor(record.txid);
  } catch (err) {
    // Unavailable is NEVER success.
    const detail =
      err instanceof BlockchainUnavailableError
        ? "Blockchain service unavailable — anchor could not be checked"
        : err instanceof BlockchainServiceError
          ? "Blockchain service returned an invalid response — anchor could not be checked"
          : "Anchor could not be checked";
    return { check: { name, status: "UNAVAILABLE", detail }, blockchain: summary() };
  }
  const ev = evaluateOnChain(record, result, expected, now);
  saveEvaluation(deps.db, record, result, ev, now);
  return { check: { name, status: ev.check, detail: ev.detail }, blockchain: summary() };
}

export async function verifyPresentation(deps: AppDeps, user: AuthUser, p: Presentation) {
  const { db, clock } = deps;
  const payloadParse = signedPayloadSchema.safeParse(p.credential.payload);
  const parsed = payloadParse.success ? payloadParse.data : null;

  const checks: Check[] = [];
  let blockchain: Record<string, unknown> | null = null;
  let verifiedClaims: Record<string, unknown> | null = null;
  let credentialId: string | null = null;

  // Pre-check: do not even contact the blockchain service without a valid grant.
  const preGrant = getGrantRow(db, p.grantId);
  const pre = checkAccessGrant(user, preGrant, p.credential.payload.id, clock());

  // The ONLY await happens here, before any consent/revocation decision. Everything below
  // re-reads the DB and runs synchronously (single-threaded Node + synchronous node:sqlite),
  // so a revocation that lands while the blockchain call is in flight is always observed.
  let anchor: Awaited<ReturnType<typeof checkAnchor>> | null = null;
  if (pre.status === "PASS" && preGrant) {
    anchor = await checkAnchor(deps, p, getCredentialRow(db, preGrant.credential_id)!, clock());
  }

  const now = clock();
  const grant = getGrantRow(db, p.grantId);
  const access = checkAccessGrant(user, grant, p.credential.payload.id, now);
  checks.push(access);

  if (access.status === "PASS" && grant && anchor) {
    const cred = getCredentialRow(db, grant.credential_id)!;
    credentialId = cred.id;
    checks.push(checkSignature(deps, p, parsed));
    checks.push(checkDisclosurePolicy(p, grant));
    checks.push(checkDisclosureIntegrity(p, parsed));
    checks.push(
      parsed && now < new Date(parsed.expiresAt)
        ? { name: "EXPIRATION", status: "PASS", detail: `Valid until ${parsed.expiresAt}` }
        : { name: "EXPIRATION", status: "FAIL", detail: parsed ? `Credential expired at ${parsed.expiresAt}` : "Expiry unknown" },
    );
    checks.push(
      cred.revoked_at
        ? { name: "REVOCATION", status: "FAIL", detail: "Credential has been revoked by the issuer" }
        : { name: "REVOCATION", status: "PASS", detail: "Not revoked" },
    );
    checks.push(anchor.check);
    blockchain = anchor.blockchain;

    const ok = (n: CheckName) => checks.find((c) => c.name === n)?.status === "PASS";
    if (ok("ISSUER_SIGNATURE") && ok("DISCLOSURE_POLICY") && ok("DISCLOSURE_INTEGRITY")) {
      verifiedClaims = Object.fromEntries(p.disclosures.map((d) => [d.name, d.value]));
    }
  } else {
    // Without a valid grant, nothing about the credential is evaluated or revealed.
    for (const n of CHECK_ORDER.slice(1)) checks.push({ name: n, status: "SKIPPED", detail: "Access grant check failed" });
  }

  const result = overallResult(checks);
  const id = randomUUID();
  const ownGrant = grant && grant.university_org_id === user.organizationId ? grant : undefined;
  run(
    db,
    `INSERT INTO verifications (id, grant_id, credential_id, university_org_id, verified_by_user_id, result, checks_json,
                                blockchain_json, verified_at)
     VALUES ($id, $grant, $cred, $org, $user, $result, $checks, $bc, $now)`,
    {
      id,
      grant: ownGrant?.id ?? null,
      cred: credentialId,
      org: user.organizationId!,
      user: user.id,
      result,
      checks: JSON.stringify(checks),
      bc: blockchain ? JSON.stringify(blockchain) : null,
      now: now.toISOString(),
    },
  );
  const cred = credentialId ? getCredentialRow(db, credentialId) : undefined;
  audit(db, clock, {
    actor: user,
    action: "VERIFICATION_PERFORMED",
    outcome: result === "VALID" ? "SUCCESS" : "FAILURE",
    targetType: "verification",
    targetId: id,
    subjectStudentId: ownGrant?.student_id,
    issuerOrgId: cred?.issuer_org_id,
  });

  return {
    id,
    verifiedAt: now.toISOString(),
    grantId: ownGrant?.id ?? p.grantId,
    credentialId,
    result,
    checks,
    verifiedClaims,
    blockchain,
  };
}

/** Verification history of the university. Claim values are not stored, so verifiedClaims is always null here. */
export function listVerifications(deps: AppDeps, user: AuthUser) {
  const rows = getAll<{
    id: string;
    grant_id: string | null;
    credential_id: string | null;
    result: VerificationOutcome;
    checks_json: string;
    blockchain_json: string | null;
    verified_at: string;
  }>(
    deps.db,
    `SELECT id, grant_id, credential_id, result, checks_json, blockchain_json, verified_at
       FROM verifications WHERE university_org_id = $org ORDER BY verified_at DESC, rowid DESC LIMIT 200`,
    { org: user.organizationId! },
  );
  return rows.map((r) => ({
    id: r.id,
    verifiedAt: r.verified_at,
    grantId: r.grant_id,
    credentialId: r.credential_id,
    result: r.result,
    checks: JSON.parse(r.checks_json) as Check[],
    verifiedClaims: null,
    blockchain: r.blockchain_json ? (JSON.parse(r.blockchain_json) as Record<string, unknown>) : null,
  }));
}

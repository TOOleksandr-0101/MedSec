import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getAll, getOne, run, type DB } from "../db/database.js";
import { generateIssuerKeyPair, keyIdFromPublicKey, publicKeyFromPrivatePem } from "../crypto/signing.js";
import { AppError } from "../errors.js";

/**
 * Trusted issuer key registry (docs/api.md §3.8).
 * - Private keys: PKCS#8 PEM files in ISSUER_KEYS_DIR (git-ignored, mode 0600).
 * - Public keys: issuer_keys table = the ONLY trust anchor used by verification.
 */

function keyFile(keysDir: string, orgId: string): string {
  if (!/^[0-9a-f-]{36}$/.test(orgId)) throw new Error("invalid organization id");
  return path.join(keysDir, `${orgId}.ed25519.pem`);
}

/** Ensure the clinic has a persistent key file and an active registry entry. Returns keyId. */
export function ensureIssuerKey(db: DB, keysDir: string, orgId: string, now: Date): string {
  mkdirSync(keysDir, { recursive: true, mode: 0o700 });
  const file = keyFile(keysDir, orgId);
  if (!existsSync(file)) {
    const pair = generateIssuerKeyPair();
    writeFileSync(file, pair.privateKeyPem, { mode: 0o600 });
  }
  chmodSync(file, 0o600);
  const publicKeyPem = publicKeyFromPrivatePem(readFileSync(file, "utf8"));
  const keyId = keyIdFromPublicKey(publicKeyPem);
  const existing = getOne<{ key_id: string }>(db, "SELECT key_id FROM issuer_keys WHERE key_id = $k", { k: keyId });
  if (!existing) {
    run(
      db,
      `INSERT INTO issuer_keys (key_id, organization_id, public_key_pem, status, created_at)
       VALUES ($k, $org, $pem, 'active', $now)`,
      { k: keyId, org: orgId, pem: publicKeyPem, now: now.toISOString() },
    );
  }
  return keyId;
}

export interface RegistryKey {
  key_id: string;
  organization_id: string;
  public_key_pem: string;
  status: "active" | "revoked";
  org_type: "clinic" | "university";
}

export function findRegistryKey(db: DB, keyId: string): RegistryKey | undefined {
  return getOne<RegistryKey>(
    db,
    `SELECT k.key_id, k.organization_id, k.public_key_pem, k.status, o.type AS org_type
       FROM issuer_keys k JOIN organizations o ON o.id = k.organization_id
      WHERE k.key_id = $k`,
    { k: keyId },
  );
}

export function listPublicKeys(db: DB, orgId: string) {
  return getAll<{ key_id: string; public_key_pem: string }>(
    db,
    "SELECT key_id, public_key_pem FROM issuer_keys WHERE organization_id = $org AND status = 'active' ORDER BY created_at",
    { org: orgId },
  ).map((k) => ({ keyId: k.key_id, algorithm: "Ed25519" as const, publicKeyPem: k.public_key_pem }));
}

/**
 * Load the active signing key of a clinic. Verifies that the private key file matches
 * the registered public key, so a swapped key file cannot silently produce signatures
 * that the registry would not accept.
 */
export function loadSigningKey(db: DB, keysDir: string, orgId: string): { keyId: string; privateKeyPem: string } {
  const row = getOne<{ key_id: string; public_key_pem: string }>(
    db,
    "SELECT key_id, public_key_pem FROM issuer_keys WHERE organization_id = $org AND status = 'active' ORDER BY created_at DESC LIMIT 1",
    { org: orgId },
  );
  const file = keyFile(keysDir, orgId);
  if (!row || !existsSync(file)) {
    throw new AppError("INTERNAL_ERROR", "Issuer signing key is not configured. Run npm run keys:generate.");
  }
  const privateKeyPem = readFileSync(file, "utf8");
  if (keyIdFromPublicKey(publicKeyFromPrivatePem(privateKeyPem)) !== row.key_id) {
    throw new AppError("INTERNAL_ERROR", "Issuer signing key does not match the key registry.");
  }
  return { keyId: row.key_id, privateKeyPem };
}

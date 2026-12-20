import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from "node:crypto";
import { canonicalBytes } from "./canonical.js";
import { sha256Hex } from "./hashing.js";

/**
 * Ed25519 issuer signatures (docs/api.md §3.5).
 * Ed25519 is deterministic and needs no hash parameter (algorithm = null in Node).
 */

export interface IssuerKeyPair {
  privateKeyPem: string;
  publicKeyPem: string;
  keyId: string;
}

/** keyId = first 16 hex chars of SHA-256(SPKI DER of the public key). */
export function keyIdFromPublicKey(publicKey: KeyObject | string): string {
  const key = typeof publicKey === "string" ? createPublicKey(publicKey) : publicKey;
  const der = key.export({ type: "spki", format: "der" });
  return sha256Hex(der).slice(0, 16);
}

export function generateIssuerKeyPair(): IssuerKeyPair {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
    keyId: keyIdFromPublicKey(publicKey),
  };
}

export function publicKeyFromPrivatePem(privateKeyPem: string): string {
  return createPublicKey(createPrivateKey(privateKeyPem)).export({ type: "spki", format: "pem" }).toString();
}

/** Sign canonical(payload); returns base64url signature. */
export function signPayload(payload: unknown, privateKeyPem: string): string {
  return sign(null, canonicalBytes(payload), createPrivateKey(privateKeyPem)).toString("base64url");
}

/** Verify a base64url Ed25519 signature over canonical(payload). Never throws. */
export function verifyPayloadSignature(payload: unknown, signatureB64Url: string, publicKeyPem: string): boolean {
  try {
    const key = createPublicKey(publicKeyPem);
    if (key.asymmetricKeyType !== "ed25519") return false;
    // Exactly 64 bytes in unpadded base64url (86 chars) — rejects junk characters and
    // alternative encodings so every signature has a single valid string form.
    if (!/^[A-Za-z0-9_-]{85}[AQgw]$/.test(signatureB64Url)) return false;
    const sig = Buffer.from(signatureB64Url, "base64url");
    if (sig.length !== 64) return false;
    return verify(null, canonicalBytes(payload), key, sig);
  } catch {
    return false;
  }
}

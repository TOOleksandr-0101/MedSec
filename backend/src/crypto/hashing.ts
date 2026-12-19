import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { canonicalBytes } from "./canonical.js";

/** SHA-256 as lowercase hex. */
export function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

/** Cryptographically secure random bytes as base64url (no padding). */
export function randomBase64Url(bytes: number): string {
  return randomBytes(bytes).toString("base64url");
}

/** 16-byte salt for claim / private-data digests (docs/api.md §3.3). */
export function newSalt(): string {
  return randomBase64Url(16);
}

/** claimDigest = hex(SHA-256(canonical([salt, name, value]))) — docs/api.md §3.3 */
export function claimDigest(salt: string, name: string, value: unknown): string {
  return sha256Hex(canonicalBytes([salt, name, value]));
}

/** privateDataDigest = hex(SHA-256(canonical([privateSalt, privateData]))) — docs/api.md §3.4 */
export function privateDataDigest(salt: string, privateData: unknown): string {
  return sha256Hex(canonicalBytes([salt, privateData]));
}

/** commitment = hex(SHA-256(canonical(payload))) — docs/api.md §3.6 */
export function credentialCommitment(payload: unknown): string {
  return sha256Hex(canonicalBytes(payload));
}

/** Constant-time comparison of two hex strings of equal expected length. */
export function hexEquals(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

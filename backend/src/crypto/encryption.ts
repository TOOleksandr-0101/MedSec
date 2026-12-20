import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM for private medical data at rest.
 *
 * - A fresh random 96-bit IV per encryption (never reused with the same key).
 * - 128-bit authentication tag: any modification of ciphertext, IV, tag or AAD
 *   makes decryption fail instead of returning garbage.
 * - AAD (additional authenticated data) binds the ciphertext to its database row
 *   (the credential ID), so an attacker with DB write access cannot swap one
 *   student's encrypted record into another credential.
 */

const IV_BYTES = 12;
const TAG_BYTES = 16;

export interface EncryptedBlob {
  ciphertext: string; // base64
  iv: string; // base64
  authTag: string; // base64
}

export function encryptJson(key: Buffer, plaintext: unknown, aad: string): EncryptedBlob {
  if (key.length !== 32) throw new Error("AES-256-GCM requires a 32-byte key");
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(plaintext), "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
  };
}

/** Throws if the data was tampered with or the key/AAD is wrong. */
export function decryptJson<T = unknown>(key: Buffer, blob: EncryptedBlob, aad: string): T {
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(blob.iv, "base64"), { authTagLength: TAG_BYTES });
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(blob.authTag, "base64"));
  const plaintext = Buffer.concat([decipher.update(Buffer.from(blob.ciphertext, "base64")), decipher.final()]);
  return JSON.parse(plaintext.toString("utf8")) as T;
}

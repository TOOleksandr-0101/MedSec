import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canonical } from "../src/crypto/canonical.js";
import { decryptJson, encryptJson } from "../src/crypto/encryption.js";
import { claimDigest, credentialCommitment } from "../src/crypto/hashing.js";
import { hashPassword, verifyPassword } from "../src/crypto/passwords.js";
import { generateIssuerKeyPair, signPayload, verifyPayloadSignature } from "../src/crypto/signing.js";

describe("canonical JSON (docs/api.md §3.1)", () => {
  it("matches the contract test vector", () => {
    expect(canonical({ b: [true, null, 2], a: "Ä\n" })).toBe('{"a":"Ä\\n","b":[true,null,2]}');
  });

  it("is independent of key insertion order", () => {
    expect(canonical({ x: 1, y: { b: 2, a: 1 } })).toBe(canonical({ y: { a: 1, b: 2 }, x: 1 }));
  });

  it.each([1.5, NaN, Infinity, undefined, new Date(), "\uD800", 2n ** 60n])("rejects %s", (v) => {
    expect(() => canonical(v)).toThrow();
  });
});

describe("salted claim digests (§3.3)", () => {
  it("differ for the same value with different salts", () => {
    expect(claimDigest("salt-a", "fitForStudy", true)).not.toBe(claimDigest("salt-b", "fitForStudy", true));
  });

  it("change when the value changes", () => {
    expect(claimDigest("s", "fitForStudy", true)).not.toBe(claimDigest("s", "fitForStudy", false));
  });
});

describe("Ed25519 signatures (§3.5)", () => {
  const keys = generateIssuerKeyPair();
  const payload = { v: 1, id: "x", claimDigests: { a: "00" } };

  it("verifies an untouched payload", () => {
    expect(verifyPayloadSignature(payload, signPayload(payload, keys.privateKeyPem), keys.publicKeyPem)).toBe(true);
  });

  it("rejects a modified payload", () => {
    const sig = signPayload(payload, keys.privateKeyPem);
    expect(verifyPayloadSignature({ ...payload, id: "y" }, sig, keys.publicKeyPem)).toBe(false);
  });

  it("rejects a signature from a different key", () => {
    const other = generateIssuerKeyPair();
    expect(verifyPayloadSignature(payload, signPayload(payload, other.privateKeyPem), keys.publicKeyPem)).toBe(false);
  });

  it("returns false (does not throw) on garbage input", () => {
    expect(verifyPayloadSignature(payload, "not-a-signature", keys.publicKeyPem)).toBe(false);
    expect(verifyPayloadSignature(payload, "AAAA", "not a pem")).toBe(false);
  });

  it("produces a stable commitment for equal payloads", () => {
    expect(credentialCommitment(payload)).toBe(credentialCommitment({ claimDigests: { a: "00" }, id: "x", v: 1 }));
    expect(credentialCommitment(payload)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("AES-256-GCM", () => {
  const key = randomBytes(32);
  const data = { clinicalNotes: "Synthetic note" };

  it("round-trips and uses a fresh IV every time", () => {
    const a = encryptJson(key, data, "cred-1");
    const b = encryptJson(key, data, "cred-1");
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
    expect(decryptJson(key, a, "cred-1")).toEqual(data);
  });

  it("fails on tampered ciphertext", () => {
    const blob = encryptJson(key, data, "cred-1");
    const bytes = Buffer.from(blob.ciphertext, "base64");
    bytes[0] = bytes[0]! ^ 0xff;
    expect(() => decryptJson(key, { ...blob, ciphertext: bytes.toString("base64") }, "cred-1")).toThrow();
  });

  it("fails when moved to another credential (AAD binding)", () => {
    expect(() => decryptJson(key, encryptJson(key, data, "cred-1"), "cred-2")).toThrow();
  });

  it("fails with the wrong key", () => {
    expect(() => decryptJson(randomBytes(32), encryptJson(key, data, "c"), "c")).toThrow();
  });
});

describe("scrypt passwords", () => {
  it("verifies correct and rejects wrong passwords; hashes are salted", async () => {
    const h1 = await hashPassword("correct horse battery");
    const h2 = await hashPassword("correct horse battery");
    expect(h1).not.toBe(h2);
    expect(await verifyPassword("correct horse battery", h1)).toBe(true);
    expect(await verifyPassword("wrong", h1)).toBe(false);
    expect(await verifyPassword("x", "garbage")).toBe(false);
  });
});

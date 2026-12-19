import { beforeEach, describe, expect, it } from "vitest";
import { canonical } from "../src/crypto/canonical.js";
import { claimDigest, credentialCommitment } from "../src/crypto/hashing.js";
import { verifyPayloadSignature } from "../src/crypto/signing.js";
import { createTestContext, DAY, login, type Session, type TestContext } from "./helpers.js";
import { credentialRequest, issueCredential, SECRET_MARKERS } from "./fixtures.js";

let ctx: TestContext;
let clinic: Session;
let student: Session;

beforeEach(async () => {
  ctx = await createTestContext();
  clinic = await login(ctx, "clinic@medsec.demo");
  student = await login(ctx, "student@medsec.demo");
});

describe("credential issuance", () => {
  it("issues a signed credential whose signature verifies with the registry key", async () => {
    const cred = await issueCredential(ctx, clinic);
    expect(cred.status).toBe("active");
    expect(cred.blockchain.status).toBe("not_registered");
    expect(cred.commitment).toMatch(/^[0-9a-f]{64}$/);

    const row = ctx.db.prepare("SELECT payload_json FROM credentials WHERE id = ?").get(cred.id) as { payload_json: string };
    const payload = JSON.parse(row.payload_json);
    const keys = await clinic.get(`/api/issuers/${payload.issuer.orgId}/keys`);
    const pem = keys.body.data.keys[0].publicKeyPem;
    expect(verifyPayloadSignature(payload, cred.signature.value, pem)).toBe(true);
    expect(credentialCommitment(payload)).toBe(cred.commitment);
    expect(payload.subject).toBe(student.user.id);
  });

  it("signs salted digests, not claim values", async () => {
    const cred = await issueCredential(ctx, clinic);
    const row = ctx.db
      .prepare("SELECT payload_json, claim_salts_json FROM credentials WHERE id = ?")
      .get(cred.id) as { payload_json: string; claim_salts_json: string };
    expect(row.payload_json).not.toContain("Aigerim");
    const payload = JSON.parse(row.payload_json);
    const salts = JSON.parse(row.claim_salts_json);
    expect(payload.claimDigests.fitForStudy).toBe(claimDigest(salts.fitForStudy, "fitForStudy", true));
  });

  it("stores private data only encrypted, in a separate table", async () => {
    const cred = await issueCredential(ctx, clinic);
    const dump = JSON.stringify([
      ctx.db.prepare("SELECT * FROM credentials").all(),
      ctx.db.prepare("SELECT * FROM private_medical_data").all(),
      ctx.db.prepare("SELECT * FROM audit_logs").all(),
    ]);
    for (const marker of SECRET_MARKERS) expect(dump).not.toContain(marker);
    expect(JSON.stringify(cred)).not.toContain("SYNTHETIC-SECRET-NOTE");
  });

  it("NFC-normalizes and trims names before signing", async () => {
    const decomposed = "  Aigérim  "; // e + combining acute
    const cred = await issueCredential(ctx, clinic, {
      claims: { ...credentialRequest(ctx).claims, holderName: decomposed },
    });
    expect(cred.claims.holderName).toBe("Aigérim".normalize("NFC"));
    expect(canonical(cred.claims.holderName)).toBe(JSON.stringify("Aigérim"));
  });

  it("validates input", async () => {
    const bad = [
      credentialRequest(ctx, { expiresAt: new Date(ctx.now.getTime() - DAY).toISOString() }),
      credentialRequest(ctx, { expiresAt: new Date(ctx.now.getTime() + 3 * 365 * DAY).toISOString() }),
      credentialRequest(ctx, { claims: { ...credentialRequest(ctx).claims, fitForStudy: "yes" } }),
      credentialRequest(ctx, { claims: { ...credentialRequest(ctx).claims, dateOfBirth: "2007-02-30" } }),
      { ...credentialRequest(ctx), issuerOrgId: "11111111-1111-4111-8111-111111111111" },
      credentialRequest(ctx, { privateData: { ...credentialRequest(ctx).privateData, diagnosisCodes: ["DROP TABLE"] } }),
    ];
    for (const body of bad) {
      const res = await clinic.post("/api/credentials", body);
      expect(res.status, JSON.stringify(body).slice(0, 80)).toBe(400);
    }
  });

  it("returns 404 for unknown or non-student subject", async () => {
    expect((await clinic.post("/api/credentials", credentialRequest(ctx, { studentEmail: "x@medsec.demo" }))).status).toBe(404);
    expect(
      (await clinic.post("/api/credentials", credentialRequest(ctx, { studentEmail: "university@medsec.demo" }))).status,
    ).toBe(404);
  });

  it("only clinics can issue", async () => {
    const uni = await login(ctx, "university@medsec.demo");
    expect((await student.post("/api/credentials", credentialRequest(ctx))).status).toBe(403);
    expect((await uni.post("/api/credentials", credentialRequest(ctx))).status).toBe(403);
  });
});

describe("credential access control", () => {
  it("student sees own credentials and private data; other student gets 404", async () => {
    const cred = await issueCredential(ctx, clinic);
    expect((await student.get("/api/credentials")).body.data.credentials).toHaveLength(1);
    const priv = await student.get(`/api/credentials/${cred.id}/private`);
    expect(priv.body.data.integrity).toBe("PASS");
    expect(priv.body.data.privateData.clinicalNotes).toContain("SYNTHETIC-SECRET-NOTE");

    const other = await login(ctx, "student2@medsec.demo");
    expect((await other.get("/api/credentials")).body.data.credentials).toHaveLength(0);
    expect((await other.get(`/api/credentials/${cred.id}`)).status).toBe(404);
    expect((await other.get(`/api/credentials/${cred.id}/private`)).status).toBe(404);
  });

  it("universities can never read credentials or private data directly", async () => {
    const cred = await issueCredential(ctx, clinic);
    const uni = await login(ctx, "university@medsec.demo");
    expect((await uni.get("/api/credentials")).status).toBe(403);
    expect((await uni.get(`/api/credentials/${cred.id}`)).status).toBe(403);
    const priv = await uni.get(`/api/credentials/${cred.id}/private`);
    expect(priv.status).toBe(403);
    expect(JSON.stringify(priv.body)).not.toContain("SYNTHETIC");
  });

  it("detects tampering of encrypted private data", async () => {
    const cred = await issueCredential(ctx, clinic);
    const row = ctx.db.prepare("SELECT ciphertext FROM private_medical_data WHERE credential_id = ?").get(cred.id) as {
      ciphertext: string;
    };
    const bytes = Buffer.from(row.ciphertext, "base64");
    bytes[3] = bytes[3]! ^ 1;
    ctx.db.prepare("UPDATE private_medical_data SET ciphertext = ? WHERE credential_id = ?").run(bytes.toString("base64"), cred.id);
    const res = await student.get(`/api/credentials/${cred.id}/private`);
    expect(res.body.data).toEqual({ privateData: null, integrity: "FAIL" });
  });

  it("records private data access in the student's audit history", async () => {
    const cred = await issueCredential(ctx, clinic);
    await clinic.get(`/api/credentials/${cred.id}/private`);
    const events = (await student.get("/api/audit-logs")).body.data.events.map((e: { action: string }) => e.action);
    expect(events).toContain("PRIVATE_DATA_VIEWED");
    expect(events).toContain("CREDENTIAL_ISSUED");
  });
});

describe("credential revocation and expiry status", () => {
  it("clinic revokes; second revoke conflicts; student cannot revoke", async () => {
    const cred = await issueCredential(ctx, clinic);
    expect((await student.post(`/api/credentials/${cred.id}/revoke`, { reason: "OTHER" })).status).toBe(403);
    const r = await clinic.post(`/api/credentials/${cred.id}/revoke`, { reason: "ISSUED_IN_ERROR" });
    expect(r.body.data.credential.status).toBe("revoked");
    expect((await clinic.post(`/api/credentials/${cred.id}/revoke`, { reason: "OTHER" })).status).toBe(409);
  });

  it("reports expired status after expiresAt", async () => {
    const cred = await issueCredential(ctx, clinic, { expiresAt: new Date(ctx.now.getTime() + DAY).toISOString() });
    ctx.advance(2 * DAY);
    student = await login(ctx, "student@medsec.demo"); // previous session expired (idle timeout)
    expect((await student.get(`/api/credentials/${cred.id}`)).body.data.credential.status).toBe("expired");
    expect((await student.get("/api/credentials?status=expired")).body.data.credentials).toHaveLength(1);
  });
});

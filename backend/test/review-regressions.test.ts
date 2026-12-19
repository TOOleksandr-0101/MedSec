import request from "supertest";
import { gzipSync } from "node:zlib";
import { beforeEach, describe, expect, it } from "vitest";
import { generateIssuerKeyPair, signPayload, verifyPayloadSignature } from "../src/crypto/signing.js";
import { createTestContext, login, ORIGIN, type Session, type TestContext } from "./helpers.js";
import { issueAnchoredCredential, issueCredential } from "./fixtures.js";

/** Regression tests for findings of the adversarial security review (2026-12-19). */

const UNI1 = "22222222-2222-4222-8222-222222222222";

let ctx: TestContext;
let clinic: Session;
let student: Session;
let uni: Session;

beforeEach(async () => {
  ctx = await createTestContext();
  clinic = await login(ctx, "clinic@medsec.demo");
  student = await login(ctx, "student@medsec.demo");
  uni = await login(ctx, "university@medsec.demo");
});

async function sharedPresentation() {
  const cred = await issueAnchoredCredential(ctx, clinic);
  const g = (
    await student.post("/api/grants", {
      credentialId: cred.id,
      universityId: UNI1,
      disclosedClaims: ["holderName", "fitForStudy"],
      durationDays: 7,
    })
  ).body.data.grant;
  const p = (await uni.get(`/api/grants/${g.id}/presentation`)).body.data.presentation;
  return { cred, g, p };
}

describe("finding 1: revocation during an in-flight verification", () => {
  it("grant revoked while the blockchain call is pending → INVALID, no claims", async () => {
    const { g, p } = await sharedPresentation();
    ctx.blockchain.getAnchorDelayMs = 300;
    const pending = uni.post("/api/verifications", { presentation: p }).then((r) => r); // start now
    await new Promise((r) => setTimeout(r, 50));
    expect((await student.post(`/api/grants/${g.id}/revoke`)).status).toBe(200);
    const v = (await pending).body.data.verification;
    expect(v.result).toBe("INVALID");
    expect(v.checks[0]).toMatchObject({ name: "ACCESS_GRANT", status: "FAIL" });
    expect(v.verifiedClaims).toBeNull();
  });

  it("credential revoked while the blockchain call is pending → INVALID", async () => {
    const { cred, p } = await sharedPresentation();
    ctx.blockchain.getAnchorDelayMs = 300;
    const pending = uni.post("/api/verifications", { presentation: p }).then((r) => r);
    await new Promise((r) => setTimeout(r, 50));
    expect((await clinic.post(`/api/credentials/${cred.id}/revoke`, { reason: "OTHER" })).status).toBe(200);
    const v = (await pending).body.data.verification;
    expect(v.result).toBe("INVALID");
    expect(v.checks.find((c: { name: string }) => c.name === "REVOCATION").status).toBe("FAIL");
  });

  it("does not contact the blockchain service without a valid grant", async () => {
    const { g, p } = await sharedPresentation();
    await student.post(`/api/grants/${g.id}/revoke`);
    ctx.blockchain.available = false; // would yield UNAVAILABLE if it were called
    const v = (await uni.post("/api/verifications", { presentation: p })).body.data.verification;
    expect(v.checks.find((c: { name: string }) => c.name === "BLOCKCHAIN_ANCHOR").status).toBe("SKIPPED");
  });
});

describe("finding 2: concurrent anchor requests", () => {
  it("only one of two simultaneous requests broadcasts a transaction", async () => {
    const cred = await issueCredential(ctx, clinic);
    ctx.blockchain.anchorDelayMs = 200;
    const [a, b] = await Promise.all([
      clinic.post(`/api/credentials/${cred.id}/anchor`),
      clinic.post(`/api/credentials/${cred.id}/anchor`),
    ]);
    expect([a.status, b.status].sort()).toEqual([202, 409]);
    expect(ctx.blockchain.anchorCalls).toHaveLength(1);
  });
});

describe("finding 3: stale refresh must not overwrite a newer anchor", () => {
  it("a refresh for an old txid does not touch the re-anchored record", async () => {
    const cred = await issueCredential(ctx, clinic);
    const oldTx = (await clinic.post(`/api/credentials/${cred.id}/anchor`)).body.data.blockchain.txid;
    ctx.blockchain.memos.set(oldTx, "0".repeat(64));
    await clinic.get(`/api/credentials/${cred.id}/anchor`); // → failed

    ctx.blockchain.memos.set(oldTx, cred.commitment); // old tx would now look "confirmed"
    ctx.blockchain.getAnchorDelayMs = 300;
    const staleRefresh = clinic.get(`/api/credentials/${cred.id}/anchor`).then((r) => r);
    await new Promise((r) => setTimeout(r, 50));
    const newTx = (await clinic.post(`/api/credentials/${cred.id}/anchor`)).body.data.blockchain.txid;
    await staleRefresh;

    const row = ctx.db.prepare("SELECT txid, status, confirmations FROM blockchain_records WHERE credential_id = ?").get(cred.id) as {
      txid: string;
      status: string;
      confirmations: number;
    };
    expect(row.txid).toBe(newTx);
    expect(row.status).toBe("submitted");
    expect(row.confirmations).toBe(0);
  });
});

describe("finding 4: body-parser client errors are 4xx, not 500", () => {
  it("unsupported charset → 415", async () => {
    const res = await request(ctx.app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .set("Content-Type", "application/json; charset=latin1")
      .send('{"email":"a@b.c","password":"x"}');
    expect(res.status).toBe(415);
  });

  it("unknown content encoding → 415", async () => {
    const res = await request(ctx.app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .set("Content-Type", "application/json")
      .set("Content-Encoding", "br2")
      .send('{"email":"a@b.c","password":"x"}');
    expect(res.status).toBe(415);
  });

  it("corrupt gzip body → 400", async () => {
    const good = gzipSync('{"email":"a@b.c","password":"x"}');
    const res = await request(ctx.app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .set("Content-Type", "application/json")
      .set("Content-Encoding", "gzip")
      .send(Buffer.concat([Buffer.from("garbage"), good]));
    expect(res.status).toBe(400);
  });
});

describe("finding 5: clinic cannot see where a student shared the credential", () => {
  it("clinic audit log contains only the clinic's own actions", async () => {
    const { p } = await sharedPresentation();
    await uni.post("/api/verifications", { presentation: p });
    const events = (await clinic.get("/api/audit-logs")).body.data.events;
    const actions = events.map((e: { action: string }) => e.action);
    expect(actions).toContain("CREDENTIAL_ISSUED");
    expect(actions).not.toContain("GRANT_CREATED");
    expect(actions).not.toContain("PRESENTATION_ACCESSED");
    expect(JSON.stringify(events)).not.toContain("Demo Technical University");
  });
});

describe("finding 6: signature encoding and txid binding", () => {
  it("rejects a valid signature with junk characters appended or a non-canonical last char", () => {
    const keys = generateIssuerKeyPair();
    const payload = { a: 1 };
    const sig = signPayload(payload, keys.privateKeyPem);
    expect(verifyPayloadSignature(payload, sig, keys.publicKeyPem)).toBe(true);
    expect(verifyPayloadSignature(payload, sig + "!", keys.publicKeyPem)).toBe(false);
    expect(verifyPayloadSignature(payload, sig + "=", keys.publicKeyPem)).toBe(false);
  });

  it("a service answer about a different txid → FAIL", async () => {
    const { cred, p } = await sharedPresentation();
    const real = ctx.blockchain.getAnchor.bind(ctx.blockchain);
    const other = await ctx.blockchain.anchor(cred.commitment);
    ctx.blockchain.getAnchor = async () => real(other.txid); // answers for the wrong tx
    const v = (await uni.post("/api/verifications", { presentation: p })).body.data.verification;
    expect(v.checks.find((c: { name: string }) => c.name === "BLOCKCHAIN_ANCHOR").status).toBe("FAIL");
    expect(v.result).toBe("INVALID");
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { generateIssuerKeyPair, signPayload } from "../src/crypto/signing.js";
import { createTestContext, DAY, login, type Session, type TestContext } from "./helpers.js";
import { issueAnchoredCredential, issueCredential, SECRET_MARKERS } from "./fixtures.js";

const UNI1 = "22222222-2222-4222-8222-222222222222";
const UNI2 = "33333333-3333-4333-8333-333333333333";
const DISCLOSED = ["holderName", "fitForStudy", "physicalActivityGroup"];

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

async function grant(credentialId: string, overrides: Record<string, unknown> = {}) {
  const res = await student.post("/api/grants", {
    credentialId,
    universityId: UNI1,
    disclosedClaims: DISCLOSED,
    durationDays: 7,
    ...overrides,
  });
  if (res.status !== 201) throw new Error(`grant failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data.grant;
}

async function presentation(grantId: string, as: Session = uni) {
  const res = await as.get(`/api/grants/${grantId}/presentation`);
  if (res.status !== 200) throw new Error(`presentation failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data.presentation;
}

async function verify(p: unknown, as: Session = uni) {
  const res = await as.post("/api/verifications", { presentation: p });
  expect(res.status).toBe(200);
  return res.body.data.verification as {
    result: string;
    checks: { name: string; status: string; detail: string }[];
    verifiedClaims: Record<string, unknown> | null;
    blockchain: Record<string, unknown> | null;
  };
}

const status = (v: { checks: { name: string; status: string }[] }, name: string) =>
  v.checks.find((c) => c.name === name)?.status;

/** Credential issued, anchored, shared with UNI1; returns a fresh presentation. */
async function setup() {
  const cred = await issueAnchoredCredential(ctx, clinic);
  const g = await grant(cred.id);
  return { cred, g, p: await presentation(g.id) };
}

describe("valid credential", () => {
  it("verifies as VALID with all seven checks passing", async () => {
    const { p } = await setup();
    const v = await verify(p);
    expect(v.result).toBe("VALID");
    expect(v.checks.map((c) => c.status)).toEqual(Array(7).fill("PASS"));
    expect(v.verifiedClaims).toEqual({ holderName: "Aigerim Demo", fitForStudy: true, physicalActivityGroup: "special" });
    expect(v.blockchain).toMatchObject({ mode: "zcash-testnet", confirmations: 3 });
  });
});

describe("private data exposure prevention", () => {
  it("presentation and verification contain only disclosed claims — no private data, no hidden claims", async () => {
    const { p } = await setup();
    const v = await verify(p);
    const exposed = JSON.stringify([p, v]);
    for (const m of [...SECRET_MARKERS, "2007-03-14", "vaccinationsUpToDate\":true"]) expect(exposed).not.toContain(m);
    expect(p.disclosures.map((d: { name: string }) => d.name).sort()).toEqual([...DISCLOSED].sort());
  });

  it("verification history stores no claim values", async () => {
    const { p } = await setup();
    await verify(p);
    const history = (await uni.get("/api/verifications")).body.data.verifications;
    expect(history[0].verifiedClaims).toBeNull();
    const dbDump = JSON.stringify(ctx.db.prepare("SELECT * FROM verifications").all());
    expect(dbDump).not.toContain("Aigerim");
  });
});

describe("tampered credential", () => {
  it("rejects an altered disclosed value (DISCLOSURE_INTEGRITY)", async () => {
    const { p } = await setup();
    p.disclosures.find((d: { name: string }) => d.name === "physicalActivityGroup").value = "main";
    const v = await verify(p);
    expect(v.result).toBe("INVALID");
    expect(status(v, "DISCLOSURE_INTEGRITY")).toBe("FAIL");
    expect(v.verifiedClaims).toBeNull();
  });

  it("rejects an altered signed field (ISSUER_SIGNATURE + BLOCKCHAIN_ANCHOR)", async () => {
    const { p } = await setup();
    p.credential.payload.expiresAt = "2099-01-01T00:00:00.000Z";
    const v = await verify(p);
    expect(v.result).toBe("INVALID");
    expect(status(v, "ISSUER_SIGNATURE")).toBe("FAIL");
    expect(status(v, "BLOCKCHAIN_ANCHOR")).toBe("FAIL");
  });

  it("rejects an incorrect disclosure salt (DISCLOSURE_INTEGRITY)", async () => {
    const { p } = await setup();
    p.disclosures.find((d: { name: string }) => d.name === "fitForStudy").salt = "AAAAAAAAAAAAAAAAAAAAAA";
    const v = await verify(p);
    expect(status(v, "DISCLOSURE_INTEGRITY")).toBe("FAIL");
    expect(v.result).toBe("INVALID");
  });

  it("rejects a modified signature (one character changed)", async () => {
    const { p } = await setup();
    const sig: string = p.credential.signature.value;
    p.credential.signature.value = (sig[0] === "A" ? "B" : "A") + sig.slice(1);
    const v = await verify(p);
    expect(status(v, "ISSUER_SIGNATURE")).toBe("FAIL");
    expect(v.result).toBe("INVALID");
  });

  it("rejects a forged credential signed with a key outside the registry", async () => {
    const { p } = await setup();
    const attacker = generateIssuerKeyPair();
    p.credential.signature.value = signPayload(p.credential.payload, attacker.privateKeyPem);
    const v = await verify(p);
    expect(status(v, "ISSUER_SIGNATURE")).toBe("FAIL");
    expect(v.result).toBe("INVALID");
  });

  it("rejects a credential whose issuer key was revoked in the registry", async () => {
    const { p } = await setup();
    ctx.db.prepare("UPDATE issuer_keys SET status = 'revoked'").run();
    const v = await verify(p);
    expect(status(v, "ISSUER_SIGNATURE")).toBe("FAIL");
  });

  it("rejects an incomplete presentation (missing mandatory claim)", async () => {
    const { p } = await setup();
    p.disclosures = p.disclosures.filter((d: { name: string }) => d.name !== "fitForStudy");
    const v = await verify(p);
    expect(status(v, "DISCLOSURE_POLICY")).toBe("FAIL");
    expect(v.result).toBe("INVALID");
  });

  it("rejects extra or duplicated disclosures", async () => {
    const { p } = await setup();
    const dup = structuredClone(p);
    dup.disclosures.push(dup.disclosures[0]);
    expect(status(await verify(dup), "DISCLOSURE_POLICY")).toBe("FAIL");
    const extra = structuredClone(p);
    extra.disclosures.push({ name: "dateOfBirth", value: "2007-03-14", salt: "AAAA" });
    expect(status(await verify(extra), "DISCLOSURE_POLICY")).toBe("FAIL");
  });

  it("rejects a wrong value type without crashing", async () => {
    const { p } = await setup();
    p.disclosures.find((d: { name: string }) => d.name === "fitForStudy").value = { yes: 1.5 };
    const v = await verify(p);
    expect(status(v, "DISCLOSURE_INTEGRITY")).toBe("FAIL");
  });

  it("returns 400 for a structurally malformed presentation", async () => {
    const res = await uni.post("/api/verifications", { presentation: { format: "x" } });
    expect(res.status).toBe(400);
  });
});

describe("expired and revoked credentials", () => {
  it("expired credential → INVALID (EXPIRATION)", async () => {
    const cred = await issueCredential(ctx, clinic, { expiresAt: new Date(ctx.now.getTime() + 2 * DAY).toISOString() });
    await clinic.post(`/api/credentials/${cred.id}/anchor`);
    const g = await grant(cred.id, { durationDays: 30 }); // capped at credential expiry
    expect(new Date(g.expiresAt).getTime()).toBe(new Date(cred.expiresAt).getTime());
    const p = await presentation(g.id);
    ctx.advance(3 * DAY);
    uni = await login(ctx, "university@medsec.demo");
    const v = await verify(p);
    expect(v.result).toBe("INVALID");
    // Grant ends with the credential, so access fails first; nothing else is evaluated.
    expect(status(v, "ACCESS_GRANT")).toBe("FAIL");
  });

  it("expired credential with a still-valid grant row → EXPIRATION FAIL", async () => {
    const cred = await issueCredential(ctx, clinic, { expiresAt: new Date(ctx.now.getTime() + 2 * DAY).toISOString() });
    await clinic.post(`/api/credentials/${cred.id}/anchor`);
    const g = await grant(cred.id);
    const p = await presentation(g.id);
    // Simulate a grant that outlives the credential (defence in depth).
    ctx.db.prepare("UPDATE access_grants SET expires_at = ? WHERE id = ?").run(new Date(ctx.now.getTime() + 10 * DAY).toISOString(), g.id);
    ctx.advance(3 * DAY);
    uni = await login(ctx, "university@medsec.demo");
    const v = await verify(p);
    expect(status(v, "EXPIRATION")).toBe("FAIL");
    expect(v.result).toBe("INVALID");
  });

  it("revoked credential → INVALID (REVOCATION)", async () => {
    const { cred, p } = await setup();
    await clinic.post(`/api/credentials/${cred.id}/revoke`, { reason: "STATUS_CHANGED" });
    const v = await verify(p);
    expect(status(v, "REVOCATION")).toBe("FAIL");
    expect(v.result).toBe("INVALID");
    expect(JSON.stringify(v)).not.toContain("STATUS_CHANGED"); // reason is not disclosed to universities
  });
});

describe("consent enforcement", () => {
  it("unauthorized university cannot fetch or verify", async () => {
    const { g, p } = await setup();
    const other = await login(ctx, "university2@medsec.demo");
    expect((await other.get(`/api/grants/${g.id}/presentation`)).status).toBe(404);
    expect((await other.get("/api/grants")).body.data.grants).toHaveLength(0);
    const v = await verify(p, other);
    expect(v.result).toBe("INVALID");
    expect(status(v, "ACCESS_GRANT")).toBe("FAIL");
    expect(v.checks.slice(1).every((c) => c.status === "SKIPPED")).toBe(true);
    expect(v.verifiedClaims).toBeNull();
  });

  it("revoked access: presentation 403, verification INVALID, takes effect immediately", async () => {
    const { g, p } = await setup();
    expect((await student.post(`/api/grants/${g.id}/revoke`)).body.data.grant.status).toBe("revoked");
    const res = await uni.get(`/api/grants/${g.id}/presentation`);
    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/revoked/);
    const v = await verify(p);
    expect(v.result).toBe("INVALID");
    expect(v.checks[0]).toMatchObject({ name: "ACCESS_GRANT", status: "FAIL" });
  });

  it("expired access: presentation 403, verification INVALID", async () => {
    const { g, p } = await setup();
    ctx.advance(8 * DAY);
    uni = await login(ctx, "university@medsec.demo");
    expect((await uni.get(`/api/grants/${g.id}/presentation`)).status).toBe(403);
    expect((await verify(p)).result).toBe("INVALID");
  });

  it("presentation of another credential under a valid grant is rejected", async () => {
    const { p } = await setup();
    const other = await issueAnchoredCredential(ctx, clinic);
    const g2 = await grant(other.id, { universityId: UNI2 });
    const uni2 = await login(ctx, "university2@medsec.demo");
    const p2 = await presentation(g2.id, uni2);
    p2.grantId = p.grantId; // reuse UNI1's grant id with a different credential
    const v = await verify(p2);
    expect(status(v, "ACCESS_GRANT")).toBe("FAIL");
  });

  it("prevents duplicate active grants; allows a new one after revocation", async () => {
    const cred = await issueAnchoredCredential(ctx, clinic);
    const g = await grant(cred.id);
    const dup = await student.post("/api/grants", { credentialId: cred.id, universityId: UNI1, disclosedClaims: DISCLOSED, durationDays: 7 });
    expect(dup.status).toBe(409);
    await student.post(`/api/grants/${g.id}/revoke`);
    expect((await grant(cred.id)).status).toBe("active");
  });

  it("validates grants: mandatory claims, ownership, grantee type, credential state", async () => {
    const cred = await issueAnchoredCredential(ctx, clinic);
    const base = { credentialId: cred.id, universityId: UNI1, disclosedClaims: DISCLOSED, durationDays: 7 };
    expect((await student.post("/api/grants", { ...base, disclosedClaims: ["physicalActivityGroup"] })).status).toBe(400);
    expect((await student.post("/api/grants", { ...base, durationDays: 365 })).status).toBe(400);
    expect((await student.post("/api/grants", { ...base, universityId: "11111111-1111-4111-8111-111111111111" })).status).toBe(404);
    const other = await login(ctx, "student2@medsec.demo");
    expect((await other.post("/api/grants", base)).status).toBe(404);
    expect((await uni.post("/api/grants", base)).status).toBe(403);
    await clinic.post(`/api/credentials/${cred.id}/revoke`, { reason: "OTHER" });
    expect((await student.post("/api/grants", base)).status).toBe(409);
  });

  it("only the owning student can revoke a grant", async () => {
    const { g } = await setup();
    const other = await login(ctx, "student2@medsec.demo");
    expect((await other.post(`/api/grants/${g.id}/revoke`)).status).toBe(404);
    expect((await uni.post(`/api/grants/${g.id}/revoke`)).status).toBe(403);
  });

  it("student's access history shows the university's accesses", async () => {
    const { p } = await setup();
    await verify(p);
    const events = (await student.get("/api/audit-logs")).body.data.events;
    const actions = events.map((e: { action: string }) => e.action);
    expect(actions).toEqual(expect.arrayContaining(["GRANT_CREATED", "PRESENTATION_ACCESSED", "VERIFICATION_PERFORMED"]));
    const access = events.find((e: { action: string }) => e.action === "PRESENTATION_ACCESSED");
    expect(access.actor.organizationName).toBe("Demo Technical University");
    expect(JSON.stringify(events)).not.toContain("Aigerim");
  });
});

describe("blockchain verification", () => {
  it("incorrect on-chain commitment → INVALID", async () => {
    const { cred, p } = await setup();
    const txid = (await clinic.get(`/api/credentials/${cred.id}`)).body.data.credential.blockchain.txid;
    ctx.blockchain.memos.set(txid, "a".repeat(64));
    const v = await verify(p);
    expect(status(v, "BLOCKCHAIN_ANCHOR")).toBe("FAIL");
    expect(v.result).toBe("INVALID");
  });

  it("missing blockchain connection → INDETERMINATE, never VALID", async () => {
    const { p } = await setup();
    ctx.blockchain.available = false;
    const v = await verify(p);
    expect(status(v, "BLOCKCHAIN_ANCHOR")).toBe("UNAVAILABLE");
    expect(v.result).toBe("INDETERMINATE");
    expect(v.verifiedClaims).not.toBeNull(); // signature/integrity were still checked
  });

  it("unconfirmed anchor → INDETERMINATE", async () => {
    ctx.blockchain.confirmations = 0;
    const { p } = await setup();
    const v = await verify(p);
    expect(status(v, "BLOCKCHAIN_ANCHOR")).toBe("UNAVAILABLE");
    expect(v.result).toBe("INDETERMINATE");
  });

  it("never anchored → INVALID", async () => {
    const cred = await issueCredential(ctx, clinic);
    const g = await grant(cred.id);
    const v = await verify(await presentation(g.id));
    expect(status(v, "BLOCKCHAIN_ANCHOR")).toBe("FAIL");
    expect(v.result).toBe("INVALID");
  });

  it("simulated anchor → SIMULATED / INDETERMINATE, never VALID", async () => {
    ctx.blockchain.mode = "simulation";
    const { p } = await setup();
    const v = await verify(p);
    expect(status(v, "BLOCKCHAIN_ANCHOR")).toBe("SIMULATED");
    expect(v.result).toBe("INDETERMINATE");
    expect(v.blockchain?.mode).toBe("simulation");
  });

  it("mode switch after anchoring (simulation → testnet) → FAIL", async () => {
    ctx.blockchain.mode = "simulation";
    const { p } = await setup();
    ctx.blockchain.mode = "zcash-testnet";
    const v = await verify(p);
    expect(status(v, "BLOCKCHAIN_ANCHOR")).toBe("FAIL");
  });

  it("ignores a txid injected into presentation.anchor", async () => {
    const cred = await issueCredential(ctx, clinic); // not anchored
    const g = await grant(cred.id);
    const p = await presentation(g.id);
    const fake = await ctx.blockchain.anchor(cred.commitment); // exists on "chain", but not registered by backend
    p.anchor = { network: "testnet", txid: fake.txid };
    expect(status(await verify(p), "BLOCKCHAIN_ANCHOR")).toBe("FAIL");
  });
});

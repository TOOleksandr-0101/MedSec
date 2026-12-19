import { describe, expect, it } from "vitest";
import { createTestContext, login } from "./helpers.js";
import { credentialRequest, SECRET_MARKERS } from "./fixtures.js";

/**
 * The seven-step hackathon demo (docs/api.md §8), end to end through the HTTP API.
 * The blockchain service is the in-memory test double (mode "zcash-testnet" in tests only).
 */
describe("end-to-end demo flow", () => {
  it("runs all seven demo steps", async () => {
    const ctx = await createTestContext();

    // 1. Clinic issues a signed credential
    const clinic = await login(ctx, "clinic@medsec.demo");
    const issued = await clinic.post("/api/credentials", credentialRequest(ctx));
    expect(issued.status).toBe(201);
    const cred = issued.body.data.credential;
    expect(cred.signature.algorithm).toBe("Ed25519");

    // 2. Commitment registered using Zcash
    expect((await clinic.post(`/api/credentials/${cred.id}/anchor`)).status).toBe(202);
    const anchor = (await clinic.get(`/api/credentials/${cred.id}/anchor`)).body.data.blockchain;
    expect(anchor.status).toBe("confirmed");

    // 3. Student grants access to a university
    const student = await login(ctx, "student@medsec.demo");
    const unis = (await student.get("/api/organizations?type=university")).body.data.organizations;
    const target = unis.find((o: { name: string }) => o.name === "Demo Technical University");
    const g = await student.post("/api/grants", {
      credentialId: cred.id,
      universityId: target.id,
      disclosedClaims: ["holderName", "fitForStudy"],
      durationDays: 7,
    });
    expect(g.status).toBe(201);
    const grantId = g.body.data.grant.id;

    // 4. University verifies the credential
    const uni = await login(ctx, "university@medsec.demo");
    expect((await uni.get("/api/grants?status=active")).body.data.grants).toHaveLength(1);
    const presentation = (await uni.get(`/api/grants/${grantId}/presentation`)).body.data.presentation;
    const ok = (await uni.post("/api/verifications", { presentation })).body.data.verification;
    expect(ok.result).toBe("VALID");
    expect(ok.verifiedClaims).toEqual({ holderName: "Aigerim Demo", fitForStudy: true });

    // 5. Private medical information remains hidden
    const leaked = JSON.stringify([presentation, ok]);
    for (const m of [...SECRET_MARKERS, "physicalActivityGroup\":\"special", "2007-03-14"]) expect(leaked).not.toContain(m);
    expect((await uni.get(`/api/credentials/${cred.id}/private`)).status).toBe(403);

    // 6. An altered credential is rejected
    const tampered = structuredClone(presentation);
    tampered.disclosures.find((d: { name: string }) => d.name === "fitForStudy").value = false;
    const bad = (await uni.post("/api/verifications", { presentation: tampered })).body.data.verification;
    expect(bad.result).toBe("INVALID");

    // 7. The student revokes access
    expect((await student.post(`/api/grants/${grantId}/revoke`)).status).toBe(200);
    expect((await uni.get(`/api/grants/${grantId}/presentation`)).status).toBe(403);
    const after = (await uni.post("/api/verifications", { presentation })).body.data.verification;
    expect(after.result).toBe("INVALID");
    expect(after.checks[0]).toMatchObject({ name: "ACCESS_GRANT", status: "FAIL" });
  });
});

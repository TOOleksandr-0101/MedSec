import { beforeEach, describe, expect, it } from "vitest";
import { createTestContext, login, type Session, type TestContext } from "./helpers.js";
import { issueCredential, SECRET_MARKERS } from "./fixtures.js";

let ctx: TestContext;
let clinic: Session;

beforeEach(async () => {
  ctx = await createTestContext();
  clinic = await login(ctx, "clinic@medsec.demo");
});

describe("blockchain anchoring", () => {
  it("sends only the commitment to the blockchain service", async () => {
    const cred = await issueCredential(ctx, clinic);
    const res = await clinic.post(`/api/credentials/${cred.id}/anchor`);
    expect(res.status).toBe(202);
    expect(res.body.data.blockchain).toMatchObject({ status: "submitted", mode: "zcash-testnet" });
    expect(ctx.blockchain.anchorCalls).toEqual([cred.commitment]);
    for (const m of [...SECRET_MARKERS, "Aigerim", cred.id]) expect(JSON.stringify(ctx.blockchain.anchorCalls)).not.toContain(m);
  });

  it("refresh confirms a matching on-chain commitment", async () => {
    const cred = await issueCredential(ctx, clinic);
    await clinic.post(`/api/credentials/${cred.id}/anchor`);
    const res = await clinic.get(`/api/credentials/${cred.id}/anchor`);
    expect(res.body.data.blockchain).toMatchObject({ status: "confirmed", confirmations: 3 });
  });

  it("marks the anchor failed when the on-chain commitment is incorrect", async () => {
    const cred = await issueCredential(ctx, clinic);
    const txid = (await clinic.post(`/api/credentials/${cred.id}/anchor`)).body.data.blockchain.txid;
    ctx.blockchain.memos.set(txid, "f".repeat(64));
    const res = await clinic.get(`/api/credentials/${cred.id}/anchor`);
    expect(res.body.data.blockchain.status).toBe("failed");
  });

  it("returns 503 and records nothing when the blockchain service is down", async () => {
    const cred = await issueCredential(ctx, clinic);
    ctx.blockchain.available = false;
    const res = await clinic.post(`/api/credentials/${cred.id}/anchor`);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("BLOCKCHAIN_UNAVAILABLE");
    const after = await clinic.get(`/api/credentials/${cred.id}`);
    expect(after.body.data.credential.blockchain.status).toBe("not_registered");
  });

  it("prevents double anchoring but allows retry after failure", async () => {
    const cred = await issueCredential(ctx, clinic);
    const txid = (await clinic.post(`/api/credentials/${cred.id}/anchor`)).body.data.blockchain.txid;
    expect((await clinic.post(`/api/credentials/${cred.id}/anchor`)).status).toBe(409);
    ctx.blockchain.memos.set(txid, "0".repeat(64));
    await clinic.get(`/api/credentials/${cred.id}/anchor`); // → failed
    expect((await clinic.post(`/api/credentials/${cred.id}/anchor`)).status).toBe(202);
  });

  it("labels simulated anchors and hides explorer links for them", async () => {
    ctx.blockchain.mode = "simulation";
    const cred = await issueCredential(ctx, clinic);
    const res = await clinic.post(`/api/credentials/${cred.id}/anchor`);
    expect(res.body.data.blockchain.mode).toBe("simulation");
    expect(res.body.data.blockchain.explorerUrl).toBeNull();
  });

  it("only the issuing clinic can anchor", async () => {
    const cred = await issueCredential(ctx, clinic);
    const student = await login(ctx, "student@medsec.demo");
    const uni = await login(ctx, "university@medsec.demo");
    expect((await student.post(`/api/credentials/${cred.id}/anchor`)).status).toBe(403);
    expect((await uni.post(`/api/credentials/${cred.id}/anchor`)).status).toBe(403);
  });
});

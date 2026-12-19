import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { createHttpBlockchainClient } from "../../src/services/blockchain-client.js";
import { createTestContext, login } from "../helpers.js";
import { credentialRequest, SECRET_MARKERS } from "../fixtures.js";

/**
 * REAL Zcash end-to-end acceptance test — PENDING until the feature/zcash service exists.
 *
 * Skipped unless ZCASH_E2E=1. Runs the backend in-process (in-memory DB) against the REAL
 * blockchain service and requires a genuine VALID result:
 *
 *   ZCASH_E2E=1 ZCASH_SERVICE_URL=http://localhost:4000 ZCASH_SERVICE_TOKEN=<token> npm run test:zcash
 *
 * Optional: ZCASH_CONFIRM_TIMEOUT_S (default 900), ZCASH_POLL_INTERVAL_S (default 15).
 * Uses testnet only; each run broadcasts ONE testnet transaction.
 */
const enabled = process.env.ZCASH_E2E === "1";
const CONFIRM_TIMEOUT_S = Number(process.env.ZCASH_CONFIRM_TIMEOUT_S ?? 900);
const POLL_S = Number(process.env.ZCASH_POLL_INTERVAL_S ?? 15);

describe.skipIf(!enabled)("REAL Zcash testnet end-to-end (requires feature/zcash service)", () => {
  it(
    "anchors a commitment on testnet, confirms it and verifies VALID; tamper and revoke fail",
    async () => {
      const blockchain = createHttpBlockchainClient({
        url: process.env.ZCASH_SERVICE_URL,
        token: process.env.ZCASH_SERVICE_TOKEN,
        timeoutMs: 10_000,
        anchorTimeoutMs: 120_000,
      });
      const health = await blockchain.health();
      // This test is only meaningful against the real service.
      expect(health.mode).toBe("zcash-testnet");

      const base = await createTestContext();
      const ctx = { ...base, app: createApp({ db: base.db, config: base.config, blockchain, clock: () => base.now }) };
      const clinic = await login(ctx, "clinic@medsec.demo");
      const cred = (await clinic.post("/api/credentials", credentialRequest(ctx))).body.data.credential;

      const t0 = Date.now();
      const anchored = await clinic.post(`/api/credentials/${cred.id}/anchor`);
      const submitMs = Date.now() - t0;
      expect(anchored.status, JSON.stringify(anchored.body)).toBe(202);
      const txid: string = anchored.body.data.blockchain.txid;
      console.info(`[zcash-e2e] txid=${txid} submit latency=${submitMs} ms`);

      let status = "submitted";
      const deadline = Date.now() + CONFIRM_TIMEOUT_S * 1000;
      while (status === "submitted" && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, POLL_S * 1000));
        const r = await clinic.get(`/api/credentials/${cred.id}/anchor`);
        if (r.status === 200) status = r.body.data.blockchain.status;
      }
      console.info(`[zcash-e2e] status=${status} after ${Math.round((Date.now() - t0) / 1000)} s`);
      expect(status).toBe("confirmed");

      // Independent read-back: the service must report OUR commitment for OUR txid.
      const onChain = await blockchain.getAnchor(txid);
      expect(onChain.txid).toBe(txid);
      expect(onChain.commitment).toBe(cred.commitment);
      expect(onChain.mode).toBe("zcash-testnet");

      const student = await login(ctx, "student@medsec.demo");
      const g = (
        await student.post("/api/grants", {
          credentialId: cred.id,
          universityId: "22222222-2222-4222-8222-222222222222",
          disclosedClaims: ["holderName", "fitForStudy"],
          durationDays: 7,
        })
      ).body.data.grant;
      const uni = await login(ctx, "university@medsec.demo");
      const p = (await uni.get(`/api/grants/${g.id}/presentation`)).body.data.presentation;
      const v = (await uni.post("/api/verifications", { presentation: p })).body.data.verification;
      expect(v.checks.find((c: { name: string }) => c.name === "BLOCKCHAIN_ANCHOR").status).toBe("PASS");
      expect(v.result).toBe("VALID");
      for (const m of SECRET_MARKERS) expect(JSON.stringify([p, v])).not.toContain(m);

      const tampered = structuredClone(p);
      tampered.disclosures.find((d: { name: string }) => d.name === "fitForStudy").value = false;
      expect((await uni.post("/api/verifications", { presentation: tampered })).body.data.verification.result).toBe("INVALID");

      await student.post(`/api/grants/${g.id}/revoke`);
      expect((await uni.post("/api/verifications", { presentation: p })).body.data.verification.result).toBe("INVALID");
    },
    (CONFIRM_TIMEOUT_S + 300) * 1000,
  );
});

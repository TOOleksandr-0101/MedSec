import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { startSimulator } from "../scripts/blockchain-simulator.js";
import { createApp } from "../src/app.js";
import {
  BlockchainServiceError,
  BlockchainUnavailableError,
  createHttpBlockchainClient,
} from "../src/services/blockchain-client.js";
import { createTestContext, login } from "./helpers.js";
import { credentialRequest } from "./fixtures.js";

/** Integration tests of the real HTTP client against real HTTP servers. */

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise((r) => s.close(r))));
});

const urlOf = (s: Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;

async function rawServer(handler: Parameters<typeof createServer>[1]): Promise<Server> {
  const s = createServer(handler);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  servers.push(s);
  return s;
}

async function simulator(opts: Parameters<typeof startSimulator>[1] = {}) {
  const s = await startSimulator(0, opts);
  servers.push(s);
  return s;
}

const COMMITMENT = "ab".repeat(32);

describe("HTTP blockchain client against the simulator", () => {
  it("anchors and reads back a commitment, reporting simulation mode", async () => {
    const s = await simulator({ token: "secret", confirmDelayMs: 0 });
    const client = createHttpBlockchainClient({ url: urlOf(s), token: "secret", timeoutMs: 2000 });
    expect((await client.health()).mode).toBe("simulation");
    const sub = await client.anchor(COMMITMENT);
    expect(sub).toMatchObject({ status: "submitted", mode: "simulation" });
    const st = await client.getAnchor(sub.txid);
    expect(st).toMatchObject({ status: "confirmed", commitment: COMMITMENT, mode: "simulation" });
  });

  it("rejects a wrong service token as a service error", async () => {
    const s = await simulator({ token: "secret" });
    const client = createHttpBlockchainClient({ url: urlOf(s), token: "wrong", timeoutMs: 2000 });
    await expect(client.anchor(COMMITMENT)).rejects.toBeInstanceOf(BlockchainServiceError);
  });
});

describe("HTTP blockchain client failure modes", () => {
  it("not configured → unavailable", async () => {
    const client = createHttpBlockchainClient({ timeoutMs: 500 });
    await expect(client.health()).rejects.toBeInstanceOf(BlockchainUnavailableError);
  });

  it("connection refused → unavailable", async () => {
    const s = await rawServer(() => {});
    const url = urlOf(s);
    await new Promise((r) => s.close(r));
    servers.splice(servers.indexOf(s), 1);
    const client = createHttpBlockchainClient({ url, timeoutMs: 500 });
    await expect(client.health()).rejects.toBeInstanceOf(BlockchainUnavailableError);
  });

  it("hanging service → unavailable after timeout", async () => {
    const s = await rawServer(() => {
      /* never respond */
    });
    const client = createHttpBlockchainClient({ url: urlOf(s), timeoutMs: 200 });
    await expect(client.health()).rejects.toMatchObject({ reason: "timeout" });
  });

  it("503 from the service → unavailable with its error code", async () => {
    const s = await rawServer((_req, res) => {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { code: "INSUFFICIENT_FUNDS", message: "x" } }));
    });
    const client = createHttpBlockchainClient({ url: urlOf(s), timeoutMs: 500 });
    await expect(client.anchor(COMMITMENT)).rejects.toMatchObject({ reason: "INSUFFICIENT_FUNDS" });
  });

  it("response violating the contract → service error (not trusted)", async () => {
    const s = await rawServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "ok", mode: "definitely-real-zcash", network: "x" }));
    });
    const client = createHttpBlockchainClient({ url: urlOf(s), timeoutMs: 500 });
    await expect(client.health()).rejects.toBeInstanceOf(BlockchainServiceError);
  });
});

describe("full stack with the simulator over HTTP", () => {
  it("a credential anchored on the simulator verifies as INDETERMINATE, never VALID", async () => {
    const s = await simulator({ confirmDelayMs: 0 });
    const base = await createTestContext();
    const blockchain = createHttpBlockchainClient({ url: urlOf(s), timeoutMs: 2000 });
    const ctx = { ...base, app: createApp({ db: base.db, config: base.config, blockchain, clock: () => base.now }) };

    const clinic = await login(ctx, "clinic@medsec.demo");
    const cred = (await clinic.post("/api/credentials", credentialRequest(ctx))).body.data.credential;
    const anchored = (await clinic.post(`/api/credentials/${cred.id}/anchor`)).body.data.blockchain;
    expect(anchored.mode).toBe("simulation");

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
    expect(v.checks.find((c: { name: string }) => c.name === "BLOCKCHAIN_ANCHOR").status).toBe("SIMULATED");
    expect(v.result).toBe("INDETERMINATE");
  });
});

describe("anchor submission timeout (ambiguous outcome)", () => {
  it("uses the longer anchor timeout for POST /anchors and the short one for reads", async () => {
    const s = await rawServer((req, res) => {
      setTimeout(() => {
        res.writeHead(req.method === "POST" ? 202 : 200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify(
            req.method === "POST"
              ? { txid: "cd".repeat(32), status: "submitted", mode: "zcash-testnet", network: "testnet", explorerUrl: null }
              : { status: "ok", mode: "zcash-testnet", network: "testnet" },
          ),
        );
      }, 300);
    });
    const client = createHttpBlockchainClient({ url: urlOf(s), timeoutMs: 100, anchorTimeoutMs: 2000 });
    await expect(client.health()).rejects.toMatchObject({ reason: "timeout" });
    await expect(client.anchor(COMMITMENT)).resolves.toMatchObject({ status: "submitted" });
  });

  it("a timed-out anchor request returns 503 with an 'outcome unknown' message and records nothing", async () => {
    const s = await rawServer(() => {
      /* simulate a slow broadcast that never answers in time */
    });
    const base = await createTestContext();
    const blockchain = createHttpBlockchainClient({ url: urlOf(s), timeoutMs: 100, anchorTimeoutMs: 200 });
    const ctx = { ...base, app: createApp({ db: base.db, config: base.config, blockchain, clock: () => base.now }) };
    const clinic = await login(ctx, "clinic@medsec.demo");
    const cred = (await clinic.post("/api/credentials", credentialRequest(ctx))).body.data.credential;
    const res = await clinic.post(`/api/credentials/${cred.id}/anchor`);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("BLOCKCHAIN_UNAVAILABLE");
    expect(res.body.error.message).toMatch(/may still have been broadcast/);
    const after = (await clinic.get(`/api/credentials/${cred.id}`)).body.data.credential;
    expect(after.blockchain.status).toBe("not_registered");
  });
});

describe("privacy: what the blockchain service and the logs receive", () => {
  it("blockchain service HTTP traffic contains only the commitment and the service token", async () => {
    const seen: { method: string; url: string; headers: Record<string, unknown>; body: string }[] = [];
    const sim = await simulator({ token: "svc-token", confirmDelayMs: 0 });
    // Transparent capturing proxy in front of the simulator.
    const proxy = await rawServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", async () => {
        seen.push({ method: req.method!, url: req.url!, headers: { ...req.headers }, body });
        const r = await fetch(urlOf(sim) + req.url, {
          method: req.method,
          headers: req.headers as Record<string, string>,
          body: req.method === "POST" ? body : undefined,
        });
        res.writeHead(r.status, { "Content-Type": "application/json" });
        res.end(await r.text());
      });
    });
    const base = await createTestContext();
    const blockchain = createHttpBlockchainClient({ url: urlOf(proxy), token: "svc-token", timeoutMs: 2000 });
    const ctx = { ...base, app: createApp({ db: base.db, config: base.config, blockchain, clock: () => base.now }) };

    const logs: string[] = [];
    const orig = { log: console.log, error: console.error, warn: console.warn };
    for (const k of ["log", "error", "warn"] as const) console[k] = (...a: unknown[]) => logs.push(a.map(String).join(" "));
    try {
      const clinic = await login(ctx, "clinic@medsec.demo");
      const cred = (await clinic.post("/api/credentials", credentialRequest(ctx))).body.data.credential;
      await clinic.post(`/api/credentials/${cred.id}/anchor`);
      await clinic.get(`/api/credentials/${cred.id}/anchor`);
      await clinic.post("/api/credentials", { ...credentialRequest(ctx), claims: { bad: "SYNTHETIC-SECRET-NOTE" } }); // error path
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
      await uni.post("/api/verifications", { presentation: p });

      const posts = seen.filter((r) => r.method === "POST");
      expect(posts).toHaveLength(1);
      expect(Object.keys(JSON.parse(posts[0]!.body))).toEqual(["commitment"]);
      expect(JSON.parse(posts[0]!.body).commitment).toBe(cred.commitment);
      const traffic = JSON.stringify(seen);
      for (const m of ["SYNTHETIC-SECRET-NOTE", "J45.0", "Dr. Demo Physician", "Aigerim", "2007-03-14", cred.id, "medsec_session"]) {
        expect(traffic).not.toContain(m);
      }
    } finally {
      Object.assign(console, orig);
    }
    const logText = logs.join("\n");
    for (const m of ["SYNTHETIC-SECRET-NOTE", "J45.0", "Dr. Demo Physician", "Aigerim", "2007-03-14"]) {
      expect(logText).not.toContain(m);
    }
  });
});

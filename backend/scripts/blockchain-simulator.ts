/**
 * ⚠️ BLOCKCHAIN SERVICE SIMULATOR — NOT ZCASH. ⚠️
 *
 * Implements the blockchain service contract (docs/api.md §5) in memory so the backend
 * and frontend can be developed before the real Zcash module (blockchain/) is ready.
 * Every response reports mode "simulation"; the backend therefore never returns VALID
 * for credentials anchored here (BLOCKCHAIN_ANCHOR = SIMULATED → INDETERMINATE).
 *
 *   npm run blockchain:sim     (port 4000, token from BLOCKCHAIN_SERVICE_TOKEN if set)
 */
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import type { Server } from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import express from "express";

export interface SimulatorOptions {
  token?: string;
  /** Time until a simulated transaction counts as confirmed. */
  confirmDelayMs?: number;
  now?: () => number;
}

export function createSimulatorApp(opts: SimulatorOptions = {}) {
  const now = opts.now ?? Date.now;
  const confirmDelayMs = opts.confirmDelayMs ?? 3000;
  const txs = new Map<string, { commitment: string; createdAt: number }>();
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "4kb" }));

  app.use((req, res, next) => {
    if (opts.token && req.get("x-service-token") !== opts.token) {
      res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Invalid service token" } });
      return;
    }
    next();
  });

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", mode: "simulation", network: "simulated", synced: true, blockHeight: null });
  });

  app.post("/anchors", (req, res) => {
    const commitment: unknown = req.body?.commitment;
    if (typeof commitment !== "string" || !/^[0-9a-f]{64}$/.test(commitment)) {
      res.status(400).json({ error: { code: "INVALID_COMMITMENT", message: "commitment must be 64 lowercase hex chars" } });
      return;
    }
    const txid = randomBytes(32).toString("hex");
    txs.set(txid, { commitment, createdAt: now() });
    res.status(202).json({ txid, status: "submitted", mode: "simulation", network: "simulated", explorerUrl: null });
  });

  app.get("/anchors/:txid", (req, res) => {
    const tx = txs.get(req.params.txid);
    if (!tx) {
      res.json({ txid: req.params.txid, status: "not_found", commitment: null, confirmations: 0, mode: "simulation", network: "simulated" });
      return;
    }
    const confirmed = now() - tx.createdAt >= confirmDelayMs;
    res.json({
      txid: req.params.txid,
      status: confirmed ? "confirmed" : "pending",
      commitment: tx.commitment,
      confirmations: confirmed ? 1 : 0,
      blockHeight: null,
      blockTime: confirmed ? new Date(tx.createdAt + confirmDelayMs).toISOString() : null,
      mode: "simulation",
      network: "simulated",
      explorerUrl: null,
    });
  });

  return app;
}

export function startSimulator(port: number, opts: SimulatorOptions = {}): Promise<Server> {
  return new Promise((resolve) => {
    const server = createSimulatorApp(opts).listen(port, "127.0.0.1", () => resolve(server));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const envFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const port = Number(process.env.SIMULATOR_PORT ?? 4000);
  await startSimulator(port, { token: process.env.BLOCKCHAIN_SERVICE_TOKEN || undefined });
  console.log("=".repeat(72));
  console.log(`⚠️  BLOCKCHAIN SIMULATOR on http://localhost:${port} — NOT ZCASH, mode = "simulation"`);
  console.log("    Credentials anchored here will verify as INDETERMINATE, never VALID.");
  console.log("=".repeat(72));
}

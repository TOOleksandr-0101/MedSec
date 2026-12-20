import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import type { Express } from "express";
import { createApp } from "../src/app.js";
import type { AppConfig } from "../src/config.js";
import { openDatabase, type DB } from "../src/db/database.js";
import { seedDatabase } from "../src/db/seed.js";
import {
  BlockchainServiceError,
  BlockchainUnavailableError,
  type AnchorStatusResult,
  type BlockchainClient,
  type BlockchainMode,
} from "../src/services/blockchain-client.js";

export const ORIGIN = "http://localhost:5173";
export const DEMO_PASSWORD = "test-demo-password-123";

/**
 * In-memory TEST DOUBLE of the blockchain service (docs/api.md §5).
 * It lets tests control mode, availability, confirmations and stored memos.
 * It is not a Zcash integration and is never used outside tests.
 */
export class FakeBlockchain implements BlockchainClient {
  mode: BlockchainMode = "zcash-testnet";
  available = true;
  confirmations = 3;
  readonly memos = new Map<string, string | null>(); // txid -> commitment
  readonly modes = new Map<string, BlockchainMode>(); // txid -> mode at anchor time
  anchorCalls: string[] = [];
  /** Artificial latency (ms) to reproduce races with in-flight requests. */
  anchorDelayMs = 0;
  getAnchorDelayMs = 0;

  private ensureUp() {
    if (!this.available) throw new BlockchainUnavailableError("connection failed");
  }

  async health() {
    this.ensureUp();
    return { status: "ok", mode: this.mode, network: "testnet", synced: true, blockHeight: 1000 };
  }

  async anchor(commitment: string) {
    if (this.anchorDelayMs) await new Promise((r) => setTimeout(r, this.anchorDelayMs));
    this.ensureUp();
    if (!/^[0-9a-f]{64}$/.test(commitment)) throw new BlockchainServiceError("INVALID_COMMITMENT");
    this.anchorCalls.push(commitment);
    const txid = randomBytes(32).toString("hex");
    this.memos.set(txid, commitment);
    this.modes.set(txid, this.mode);
    return { txid, status: "submitted" as const, mode: this.mode, network: "testnet", explorerUrl: null };
  }

  async getAnchor(txid: string): Promise<AnchorStatusResult> {
    if (this.getAnchorDelayMs) await new Promise((r) => setTimeout(r, this.getAnchorDelayMs));
    this.ensureUp();
    if (!this.memos.has(txid)) {
      return { txid, status: "not_found", commitment: null, confirmations: 0, mode: this.mode, network: "testnet" };
    }
    return {
      txid,
      status: this.confirmations > 0 ? "confirmed" : "pending",
      commitment: this.memos.get(txid) ?? null,
      confirmations: this.confirmations,
      blockHeight: 1000,
      blockTime: "2026-12-19T10:00:00.000Z",
      mode: this.mode,
      network: "testnet",
      explorerUrl: null,
    };
  }
}

export interface TestContext {
  app: Express;
  db: DB;
  blockchain: FakeBlockchain;
  config: AppConfig;
  /** Current fake time; advance with ctx.advance(ms). */
  now: Date;
  advance(ms: number): void;
}

export const DAY = 24 * 60 * 60 * 1000;

export async function createTestContext(): Promise<TestContext> {
  const keysDir = mkdtempSync(path.join(tmpdir(), "medsec-keys-"));
  const config: AppConfig = {
    nodeEnv: "test",
    port: 0,
    databasePath: ":memory:",
    issuerKeysDir: keysDir,
    dataEncryptionKey: randomBytes(32),
    allowedOrigins: [ORIGIN],
    blockchain: { timeoutMs: 1000, anchorTimeoutMs: 1000 },
  };
  const db = openDatabase(":memory:");
  const blockchain = new FakeBlockchain();
  const ctx = {
    db,
    blockchain,
    config,
    now: new Date("2026-12-19T09:00:00.000Z"),
    advance(ms: number) {
      ctx.now = new Date(ctx.now.getTime() + ms);
    },
  } as TestContext;
  await seedDatabase(db, { demoPassword: DEMO_PASSWORD, keysDir, now: ctx.now });
  ctx.app = createApp({ db, config, blockchain, clock: () => ctx.now });
  return ctx;
}

/** A logged-in supertest agent. All state-changing requests send the allowed Origin. */
export async function login(ctx: TestContext, email: string) {
  const agent = request.agent(ctx.app);
  const res = await agent.post("/api/auth/login").set("Origin", ORIGIN).send({ email, password: DEMO_PASSWORD });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return {
    agent,
    user: res.body.data.user,
    get: (url: string) => agent.get(url),
    post: (url: string, body: unknown = {}) => agent.post(url).set("Origin", ORIGIN).send(body as object),
  };
}

export type Session = Awaited<ReturnType<typeof login>>;

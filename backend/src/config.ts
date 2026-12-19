import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

/** Absolute path of the backend/ directory (independent of the current working directory). */
export const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const base64Key32 = z
  .string()
  .refine((v) => Buffer.from(v, "base64").length === 32, {
    message: "must be exactly 32 bytes, base64-encoded (generate with: openssl rand -base64 32)",
  });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_PATH: z.string().min(1).default("data/medsec.sqlite"),
  ISSUER_KEYS_DIR: z.string().min(1).default("keys"),
  DATA_ENCRYPTION_KEY: base64Key32,
  ALLOWED_ORIGINS: z
    .string()
    .default("http://localhost:5173")
    .transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean)),
  BLOCKCHAIN_SERVICE_URL: z.url().optional().or(z.literal("").transform(() => undefined)),
  BLOCKCHAIN_SERVICE_TOKEN: z.string().optional(),
  /** Timeout for status reads (GET /health, GET /anchors/:txid). */
  BLOCKCHAIN_TIMEOUT_MS: z.coerce.number().int().min(100).max(60000).default(5000),
  /** Timeout for POST /anchors: building + broadcasting a shielded Zcash transaction can be slow. */
  BLOCKCHAIN_ANCHOR_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300000).default(60000),
  SEED_DEMO_PASSWORD: z.string().min(12).optional(),
});

export type Env = z.infer<typeof envSchema>;

export interface AppConfig {
  nodeEnv: Env["NODE_ENV"];
  port: number;
  databasePath: string;
  issuerKeysDir: string;
  dataEncryptionKey: Buffer;
  allowedOrigins: string[];
  blockchain: { url?: string; token?: string; timeoutMs: number; anchorTimeoutMs: number };
  seedDemoPassword?: string;
}

/**
 * Load configuration from process.env (and backend/.env if present).
 * Fails fast with a readable message; never prints secret values.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const envFile = path.join(BACKEND_ROOT, ".env");
  if (env === process.env && existsSync(envFile)) {
    process.loadEnvFile(envFile);
  }
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${problems}\nSee backend/.env.example`);
  }
  const e = parsed.data;
  return {
    nodeEnv: e.NODE_ENV,
    port: e.PORT,
    databasePath: e.DATABASE_PATH === ":memory:" ? e.DATABASE_PATH : path.resolve(BACKEND_ROOT, e.DATABASE_PATH),
    issuerKeysDir: path.resolve(BACKEND_ROOT, e.ISSUER_KEYS_DIR),
    dataEncryptionKey: Buffer.from(e.DATA_ENCRYPTION_KEY, "base64"),
    allowedOrigins: e.ALLOWED_ORIGINS,
    blockchain: {
      url: e.BLOCKCHAIN_SERVICE_URL,
      token: e.BLOCKCHAIN_SERVICE_TOKEN,
      timeoutMs: e.BLOCKCHAIN_TIMEOUT_MS,
      anchorTimeoutMs: e.BLOCKCHAIN_ANCHOR_TIMEOUT_MS,
    },
    seedDemoPassword: e.SEED_DEMO_PASSWORD,
  };
}

import { z } from "zod";

/**
 * Client for the blockchain service (docs/api.md §5).
 *
 * The backend sends ONLY a 32-byte commitment (hex) to this service — never
 * medical data, names or identifiers. Every response is schema-validated because
 * the service is an external component. Network errors, timeouts and missing
 * configuration surface as BlockchainUnavailableError and are NEVER treated as
 * successful verification.
 */

const HEX64 = /^[0-9a-f]{64}$/;
const modeSchema = z.enum(["zcash-testnet", "zcash-mainnet", "simulation"]);
export type BlockchainMode = z.infer<typeof modeSchema>;

const healthSchema = z.object({
  status: z.string(),
  mode: modeSchema,
  network: z.string(),
  synced: z.boolean().optional(),
  blockHeight: z.number().int().nullable().optional(),
});

const submitSchema = z.object({
  txid: z.string().regex(HEX64),
  status: z.literal("submitted"),
  mode: modeSchema,
  network: z.string(),
  explorerUrl: z.string().nullable().optional(),
});

const statusSchema = z.object({
  txid: z.string(),
  status: z.enum(["pending", "confirmed", "not_found"]),
  commitment: z.string().regex(HEX64).nullable(),
  confirmations: z.number().int().min(0).nullable().optional(),
  blockHeight: z.number().int().nullable().optional(),
  blockTime: z.string().nullable().optional(),
  mode: modeSchema,
  network: z.string(),
  explorerUrl: z.string().nullable().optional(),
});

export type BlockchainHealth = z.infer<typeof healthSchema>;
export type AnchorSubmitResult = z.infer<typeof submitSchema>;
export type AnchorStatusResult = z.infer<typeof statusSchema>;

/** Service unreachable, timed out, not configured, or reported itself unavailable (503). */
export class BlockchainUnavailableError extends Error {
  constructor(readonly reason: string) {
    super(`Blockchain service unavailable: ${reason}`);
  }
}

/** Service answered, but with an error or a response that violates the contract. */
export class BlockchainServiceError extends Error {
  constructor(readonly reason: string) {
    super(`Blockchain service error: ${reason}`);
  }
}

export interface BlockchainClient {
  health(): Promise<BlockchainHealth>;
  anchor(commitment: string): Promise<AnchorSubmitResult>;
  getAnchor(txid: string): Promise<AnchorStatusResult>;
}

export function createHttpBlockchainClient(opts: {
  url?: string;
  token?: string;
  /** Status reads. */
  timeoutMs: number;
  /** Anchor submission (defaults to timeoutMs). */
  anchorTimeoutMs?: number;
}): BlockchainClient {
  async function call<T>(
    method: "GET" | "POST",
    path: string,
    schema: z.ZodType<T>,
    body?: unknown,
    timeoutMs = opts.timeoutMs,
  ): Promise<T> {
    if (!opts.url) throw new BlockchainUnavailableError("BLOCKCHAIN_SERVICE_URL is not configured");
    let res: Response;
    try {
      res = await fetch(new URL(path, opts.url), {
        method,
        headers: {
          Accept: "application/json",
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
          ...(opts.token ? { "X-Service-Token": opts.token } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const reason = err instanceof Error && err.name === "TimeoutError" ? "timeout" : "connection failed";
      throw new BlockchainUnavailableError(reason);
    }
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      throw new BlockchainServiceError(`non-JSON response (HTTP ${res.status})`);
    }
    if (res.status === 503) {
      const code = (json as { error?: { code?: unknown } })?.error?.code;
      throw new BlockchainUnavailableError(typeof code === "string" ? code : "HTTP 503");
    }
    if (!res.ok) {
      const code = (json as { error?: { code?: unknown } })?.error?.code;
      throw new BlockchainServiceError(typeof code === "string" ? code : `HTTP ${res.status}`);
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new BlockchainServiceError("response does not match the contract");
    return parsed.data;
  }

  return {
    health: () => call("GET", "/health", healthSchema),
    anchor: (commitment) =>
      call("POST", "/anchors", submitSchema, { commitment }, opts.anchorTimeoutMs ?? opts.timeoutMs),
    getAnchor: (txid) => {
      if (!HEX64.test(txid)) return Promise.reject(new BlockchainServiceError("invalid txid"));
      return call("GET", `/anchors/${txid}`, statusSchema);
    },
  };
}

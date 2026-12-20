import type { AppConfig } from "./config.js";
import type { DB } from "./db/database.js";
import type { BlockchainClient } from "./services/blockchain-client.js";

export type Role = "clinic" | "student" | "university";

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  organizationId: string | null;
}

/** Clock is injectable so tests can move time forward (expired credentials / grants / sessions). */
export type Clock = () => Date;

export interface AppDeps {
  db: DB;
  config: AppConfig;
  blockchain: BlockchainClient;
  clock: Clock;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId: string;
      user?: AuthUser;
    }
  }
}

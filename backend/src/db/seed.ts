/**
 * Database initialization and demo seed.
 *
 *   npm run db:init        → delete the local DB, recreate schema, seed demo data + issuer keys
 *   npm run keys:generate  → only ensure issuer key files exist and are registered
 *
 * Demo password comes from SEED_DEMO_PASSWORD (backend/.env); it is never hard-coded.
 */
import { existsSync, rmSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { loadConfig } from "../config.js";
import { hashPassword } from "../crypto/passwords.js";
import { ensureIssuerKey } from "../services/issuer-keys.js";
import { openDatabase, run, transaction, type DB } from "./database.js";
import { SEED_ORGS, SEED_USERS } from "./seed-data.js";

export async function seedDatabase(db: DB, opts: { demoPassword: string; keysDir: string; now?: Date }): Promise<void> {
  const now = (opts.now ?? new Date()).toISOString();
  // Hash outside the transaction (async), insert inside it.
  const passwordHashes = await Promise.all(SEED_USERS.map(() => hashPassword(opts.demoPassword)));
  transaction(db, () => {
    for (const org of SEED_ORGS) {
      run(db, "INSERT OR IGNORE INTO organizations (id, name, type, created_at) VALUES ($id, $name, $type, $now)", {
        ...org,
        now,
      });
    }
    SEED_USERS.forEach((u, i) => {
      run(
        db,
        `INSERT OR IGNORE INTO users (id, email, password_hash, display_name, role, organization_id, created_at)
         VALUES ($id, $email, $hash, $name, $role, $org, $now)`,
        { id: u.id, email: u.email, hash: passwordHashes[i]!, name: u.displayName, role: u.role, org: u.organizationId, now },
      );
    });
  });
  ensureSeedIssuerKeys(db, opts.keysDir, new Date(now));
}

export function ensureSeedIssuerKeys(db: DB, keysDir: string, now: Date): string[] {
  return SEED_ORGS.filter((o) => o.type === "clinic").map((o) => ensureIssuerKey(db, keysDir, o.id, now));
}

async function main() {
  const config = loadConfig();
  const keysOnly = process.argv.includes("--keys-only");
  const reset = process.argv.includes("--reset");

  if (keysOnly) {
    const db = openDatabase(config.databasePath);
    const ids = ensureSeedIssuerKeys(db, config.issuerKeysDir, new Date());
    console.log(`Issuer keys ready (keyIds: ${ids.join(", ")}) in ${config.issuerKeysDir}`);
    return;
  }

  if (!config.seedDemoPassword) {
    throw new Error("SEED_DEMO_PASSWORD is not set (min 12 chars). Copy backend/.env.example to backend/.env.");
  }
  if (reset && config.databasePath !== ":memory:") {
    for (const suffix of ["", "-wal", "-shm"]) {
      const f = config.databasePath + suffix;
      if (existsSync(f)) rmSync(f);
    }
  }
  const db = openDatabase(config.databasePath);
  await seedDatabase(db, { demoPassword: config.seedDemoPassword, keysDir: config.issuerKeysDir });
  db.close();
  console.log(`Database initialized at ${config.databasePath}`);
  console.log("Demo accounts (synthetic): " + SEED_USERS.map((u) => `${u.email} [${u.role}]`).join(", "));
  console.log("Password: value of SEED_DEMO_PASSWORD in backend/.env");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

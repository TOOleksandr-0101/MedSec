import { createApp } from "./app.js";
import { loadConfig, type AppConfig } from "./config.js";
import { openDatabase } from "./db/database.js";
import { createHttpBlockchainClient } from "./services/blockchain-client.js";

let config: AppConfig;
try {
  config = loadConfig();
} catch (err) {
  // Configuration problems are operator errors: print the readable message (which never
  // contains secret values) without a stack trace, and exit non-zero.
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}

const db = openDatabase(config.databasePath);
const blockchain = createHttpBlockchainClient(config.blockchain);
const app = createApp({ db, config, blockchain, clock: () => new Date() });

app.listen(config.port, "127.0.0.1", () => {
  console.log(`MedSec backend listening on http://localhost:${config.port}/api`);
  console.log(
    config.blockchain.url
      ? `Blockchain service: ${config.blockchain.url} (read timeout ${config.blockchain.timeoutMs} ms, anchor submit timeout ${config.blockchain.anchorTimeoutMs} ms)`
      : "Blockchain service: NOT CONFIGURED — all blockchain checks will be UNAVAILABLE",
  );
});

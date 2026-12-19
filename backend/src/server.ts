import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { openDatabase } from "./db/database.js";
import { createHttpBlockchainClient } from "./services/blockchain-client.js";

const config = loadConfig();
const db = openDatabase(config.databasePath);
const blockchain = createHttpBlockchainClient(config.blockchain);
const app = createApp({ db, config, blockchain, clock: () => new Date() });

app.listen(config.port, "127.0.0.1", () => {
  console.log(`MedSec backend listening on http://localhost:${config.port}/api`);
  console.log(
    config.blockchain.url
      ? `Blockchain service: ${config.blockchain.url}`
      : "Blockchain service: NOT CONFIGURED — all blockchain checks will be UNAVAILABLE",
  );
});

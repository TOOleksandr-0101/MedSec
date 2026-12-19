import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { errorHandler, notFoundHandler } from "./middleware/errors.js";
import { noStore, requestId, requireAllowedOrigin, requireJsonBody } from "./middleware/security.js";
import { authRoutes } from "./routes/auth.js";
import { credentialRoutes } from "./routes/credentials.js";
import { grantRoutes, verificationRoutes } from "./routes/grants.js";
import { miscRoutes } from "./routes/misc.js";
import type { AppDeps } from "./types.js";

/**
 * Build the Express app from injected dependencies (DB, config, blockchain client, clock),
 * so tests can run it against an in-memory DB and a fake blockchain service.
 */
export function createApp(deps: AppDeps): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", false);

  app.use(requestId());
  app.use(helmet());
  app.use(
    cors({
      // Only reflect origins from the allow-list; never "*" (credentials are involved).
      origin: (origin, cb) => cb(null, origin !== undefined && deps.config.allowedOrigins.includes(origin)),
      credentials: true,
      methods: ["GET", "POST"],
      allowedHeaders: ["Content-Type"],
    }),
  );

  const api = express.Router();
  api.use(noStore());
  api.use(requireAllowedOrigin(deps.config.allowedOrigins)); // CSRF layer 2
  api.use(requireJsonBody()); // CSRF layer 3
  api.use(express.json({ limit: "100kb", strict: true }));
  api.use(cookieParser());

  api.use("/auth", authRoutes(deps));
  api.use("/credentials", credentialRoutes(deps));
  api.use("/grants", grantRoutes(deps));
  api.use("/verifications", verificationRoutes(deps));
  api.use(miscRoutes(deps));

  app.use("/api", api);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

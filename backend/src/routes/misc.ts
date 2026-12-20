import { Router } from "express";
import { notFound } from "../errors.js";
import { currentUser, requireAuth } from "../middleware/auth.js";
import { auditQuerySchema, idParamSchema, orgQuerySchema } from "../schemas.js";
import { listAuditEvents } from "../services/audit.js";
import { listPublicKeys } from "../services/issuer-keys.js";
import { getOrganization, listOrganizations } from "../services/users.js";
import type { AppDeps } from "../types.js";

/** Health, organizations, public issuer keys, audit log. */
export function miscRoutes(deps: AppDeps): Router {
  const router = Router();
  const { db } = deps;

  // Public. Reports blockchain reachability and mode honestly (null when unreachable).
  router.get("/health", async (_req, res) => {
    let blockchain: { reachable: boolean; mode: string | null; network: string | null };
    try {
      const h = await deps.blockchain.health();
      blockchain = { reachable: true, mode: h.mode, network: h.network };
    } catch {
      blockchain = { reachable: false, mode: null, network: null };
    }
    res.json({ data: { status: "ok", blockchain } });
  });

  router.get("/organizations", requireAuth(deps), (req, res) => {
    const { type } = orgQuerySchema.parse(req.query);
    res.json({ data: { organizations: listOrganizations(db, type) } });
  });

  // Public: lets anyone verify issuer signatures offline (docs/api.md §4.8).
  router.get("/issuers/:id/keys", (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    const org = getOrganization(db, id);
    if (!org || org.type !== "clinic") throw notFound("Issuer");
    res.json({ data: { organization: org, keys: listPublicKeys(db, id) } });
  });

  router.get("/audit-logs", requireAuth(deps), (req, res) => {
    const { limit } = auditQuerySchema.parse(req.query);
    res.json({ data: { events: listAuditEvents(db, currentUser(req), limit) } });
  });

  return router;
}

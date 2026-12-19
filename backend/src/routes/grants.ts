import { Router } from "express";
import { currentUser, requireAuth, requireRole } from "../middleware/auth.js";
import { createGrantSchema, emptyBodySchema, idParamSchema, statusQuerySchema, verifyRequestSchema } from "../schemas.js";
import { createGrant, getPresentation, listGrants, revokeGrant } from "../services/grants.js";
import { listVerifications, verifyPresentation } from "../services/verification.js";
import type { AppDeps } from "../types.js";

export function grantRoutes(deps: AppDeps): Router {
  const router = Router();
  router.use(requireAuth(deps));

  router.post("/", requireRole(deps, "student"), (req, res) => {
    const input = createGrantSchema.parse(req.body);
    res.status(201).json({ data: { grant: createGrant(deps, currentUser(req), input) } });
  });

  router.get("/", requireRole(deps, "student", "university"), (req, res) => {
    const { status } = statusQuerySchema.parse(req.query);
    res.json({ data: { grants: listGrants(deps.db, currentUser(req), deps.clock(), status) } });
  });

  router.post("/:id/revoke", requireRole(deps, "student"), (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    emptyBodySchema.parse(req.body ?? {});
    res.json({ data: { grant: revokeGrant(deps, currentUser(req), id) } });
  });

  router.get("/:id/presentation", requireRole(deps, "university"), (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    res.json({ data: { presentation: getPresentation(deps, currentUser(req), id) } });
  });

  return router;
}

export function verificationRoutes(deps: AppDeps): Router {
  const router = Router();
  router.use(requireAuth(deps), requireRole(deps, "university"));

  router.post("/", async (req, res) => {
    const { presentation } = verifyRequestSchema.parse(req.body);
    res.json({ data: { verification: await verifyPresentation(deps, currentUser(req), presentation) } });
  });

  router.get("/", (req, res) => {
    res.json({ data: { verifications: listVerifications(deps, currentUser(req)) } });
  });

  return router;
}

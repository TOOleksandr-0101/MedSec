import { Router } from "express";
import { currentUser, requireAuth, requireRole } from "../middleware/auth.js";
import {
  emptyBodySchema,
  idParamSchema,
  issueCredentialSchema,
  revokeCredentialSchema,
  statusQuerySchema,
} from "../schemas.js";
import { getAnchorStatus, requestAnchor } from "../services/anchoring.js";
import {
  getCredentialForViewer,
  issueCredential,
  listCredentials,
  readPrivateData,
  revokeCredential,
  serializeCredential,
} from "../services/credentials.js";
import type { AppDeps } from "../types.js";

export function credentialRoutes(deps: AppDeps): Router {
  const router = Router();
  const { db, clock } = deps;
  router.use(requireAuth(deps));

  router.post("/", requireRole(deps, "clinic"), (req, res) => {
    const input = issueCredentialSchema.parse(req.body);
    res.status(201).json({ data: { credential: issueCredential(deps, currentUser(req), input) } });
  });

  // Universities never list credentials; they only see what a grant allows (docs/api.md §4.3).
  router.get("/", requireRole(deps, "clinic", "student"), (req, res) => {
    const { status } = statusQuerySchema.parse(req.query);
    res.json({ data: { credentials: listCredentials(db, currentUser(req), clock(), status) } });
  });

  router.get("/:id", requireRole(deps, "clinic", "student"), (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    const row = getCredentialForViewer(db, id, currentUser(req));
    res.json({ data: { credential: serializeCredential(db, row, clock()) } });
  });

  // Private clinical data: never available to universities, regardless of any grant.
  router.get("/:id/private", requireRole(deps, "clinic", "student"), (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    res.json({ data: readPrivateData(deps, currentUser(req), id) });
  });

  router.post("/:id/revoke", requireRole(deps, "clinic"), (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    const { reason } = revokeCredentialSchema.parse(req.body);
    res.json({ data: { credential: revokeCredential(deps, currentUser(req), id, reason) } });
  });

  router.post("/:id/anchor", requireRole(deps, "clinic"), async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    emptyBodySchema.parse(req.body ?? {});
    res.status(202).json({ data: { blockchain: await requestAnchor(deps, currentUser(req), id) } });
  });

  router.get("/:id/anchor", requireRole(deps, "clinic", "student"), async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    res.json({ data: { blockchain: await getAnchorStatus(deps, currentUser(req), id) } });
  });

  return router;
}

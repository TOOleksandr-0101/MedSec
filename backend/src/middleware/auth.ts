import type { RequestHandler } from "express";
import { AppError } from "../errors.js";
import { audit } from "../services/audit.js";
import { resolveSession, SESSION_COOKIE } from "../services/sessions.js";
import type { AppDeps, AuthUser, Role } from "../types.js";

/** Loads req.user from the session cookie. Every protected request re-checks the DB. */
export function requireAuth(deps: AppDeps): RequestHandler {
  return (req, _res, next) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    const user = typeof token === "string" && token.length > 0 ? resolveSession(deps.db, deps.clock, token) : null;
    if (!user) return next(new AppError("UNAUTHENTICATED", "Authentication required."));
    req.user = user;
    next();
  };
}

/** Role-based access control. Must run after requireAuth. Denials are audit-logged. */
export function requireRole(deps: AppDeps, ...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    const user = req.user;
    if (!user) return next(new AppError("UNAUTHENTICATED", "Authentication required."));
    if (!roles.includes(user.role)) {
      audit(deps.db, deps.clock, { actor: user, action: "ACCESS_DENIED", outcome: "DENIED" });
      return next(new AppError("FORBIDDEN", "Your role is not allowed to perform this action."));
    }
    next();
  };
}

/** Narrow req.user after requireAuth. */
export function currentUser(req: { user?: AuthUser }): AuthUser {
  if (!req.user) throw new AppError("UNAUTHENTICATED", "Authentication required.");
  return req.user;
}

import { randomUUID } from "node:crypto";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { AppError } from "../errors.js";

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function requestId(): RequestHandler {
  return (req, _res, next) => {
    req.requestId = randomUUID();
    next();
  };
}

/** Medical data must never be cached by browsers or intermediaries. */
export function noStore(): RequestHandler {
  return (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Pragma", "no-cache");
    next();
  };
}

/**
 * CSRF defence layer 2 (docs/api.md §1.3): every state-changing request must carry an
 * Origin header that exactly matches the allow-list. A missing Origin is rejected too.
 */
export function requireAllowedOrigin(allowedOrigins: string[]): RequestHandler {
  const allowed = new Set(allowedOrigins);
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!UNSAFE_METHODS.has(req.method)) return next();
    const origin = req.get("origin");
    if (!origin || !allowed.has(origin)) {
      return next(new AppError("ORIGIN_NOT_ALLOWED", "Request origin is not allowed."));
    }
    next();
  };
}

/** CSRF defence layer 3: HTML forms cannot send application/json. */
export function requireJsonBody(): RequestHandler {
  return (req, _res, next) => {
    if (!UNSAFE_METHODS.has(req.method)) return next();
    if (!req.is("application/json")) {
      return next(new AppError("UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json."));
    }
    next();
  };
}

/**
 * Minimal fixed-window rate limiter (in-memory, single process — sufficient for the prototype).
 */
export function createRateLimiter(opts: { windowMs: number; max: number; now?: () => number }) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  const now = opts.now ?? Date.now;
  return {
    /** Returns true if the request identified by key is allowed. */
    hit(key: string): boolean {
      const t = now();
      const entry = hits.get(key);
      if (!entry || entry.resetAt <= t) {
        hits.set(key, { count: 1, resetAt: t + opts.windowMs });
        return true;
      }
      entry.count += 1;
      return entry.count <= opts.max;
    },
    reset(key: string): void {
      hits.delete(key);
    },
  };
}

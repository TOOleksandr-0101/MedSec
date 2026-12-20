import { Router, type CookieOptions } from "express";
import { DUMMY_PASSWORD_HASH, verifyPassword } from "../crypto/passwords.js";
import { getOne } from "../db/database.js";
import { AppError } from "../errors.js";
import { currentUser, requireAuth } from "../middleware/auth.js";
import { createRateLimiter } from "../middleware/security.js";
import { loginSchema } from "../schemas.js";
import { audit } from "../services/audit.js";
import { createSession, deleteSession, SESSION_ABSOLUTE_MS, SESSION_COOKIE } from "../services/sessions.js";
import { serializeUser } from "../services/users.js";
import type { AppDeps, AuthUser, Role } from "../types.js";

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
  role: Role;
  organization_id: string | null;
}

export function authRoutes(deps: AppDeps): Router {
  const router = Router();
  const { db, clock, config } = deps;
  // 10 attempts per 15 minutes per (IP, email) pair.
  const loginLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 10, now: () => clock().getTime() });

  const cookieOptions: CookieOptions = {
    httpOnly: true,
    sameSite: "strict",
    secure: config.nodeEnv === "production",
    path: "/api",
  };

  router.post("/login", async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);
    const limiterKey = `${req.ip}|${email.toLowerCase()}`;
    if (!loginLimiter.hit(limiterKey)) {
      throw new AppError("RATE_LIMITED", "Too many login attempts. Try again later.");
    }

    const row = getOne<UserRow>(
      db,
      "SELECT id, email, password_hash, display_name, role, organization_id FROM users WHERE email = $email",
      { email },
    );
    // Always run scrypt, even for unknown emails, so timing does not reveal which accounts exist.
    const passwordOk = await verifyPassword(password, row?.password_hash ?? DUMMY_PASSWORD_HASH);
    if (!row || !passwordOk) {
      audit(db, clock, {
        actor: null,
        action: "LOGIN_FAILURE",
        outcome: "FAILURE",
        subjectStudentId: row?.role === "student" ? row.id : undefined,
      });
      // Same message for unknown email and wrong password.
      throw new AppError("UNAUTHENTICATED", "Invalid email or password.");
    }

    // Session fixation defence: drop any session presented with this request, then issue a new token.
    const previous: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof previous === "string" && previous) deleteSession(db, previous);

    const user: AuthUser = {
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      role: row.role,
      organizationId: row.organization_id,
    };
    const session = createSession(db, clock, user.id);
    loginLimiter.reset(limiterKey);
    audit(db, clock, { actor: user, action: "LOGIN_SUCCESS", outcome: "SUCCESS", targetType: "session" });

    res.cookie(SESSION_COOKIE, session.token, { ...cookieOptions, maxAge: SESSION_ABSOLUTE_MS });
    res.json({ data: { user: serializeUser(db, user) } });
  });

  router.post("/logout", requireAuth(deps), (req, res) => {
    const user = currentUser(req);
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof token === "string") deleteSession(db, token);
    audit(db, clock, { actor: user, action: "LOGOUT", outcome: "SUCCESS", targetType: "session" });
    res.clearCookie(SESSION_COOKIE, cookieOptions);
    res.status(204).end();
  });

  router.get("/me", requireAuth(deps), (req, res) => {
    res.json({ data: { user: serializeUser(db, currentUser(req)) } });
  });

  return router;
}

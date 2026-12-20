import { getOne, run, type DB } from "../db/database.js";
import { randomBase64Url, sha256Hex } from "../crypto/hashing.js";
import type { AuthUser, Clock, Role } from "../types.js";

export const SESSION_COOKIE = "medsec_session";
export const SESSION_ABSOLUTE_MS = 8 * 60 * 60 * 1000; // 8 h
export const SESSION_IDLE_MS = 60 * 60 * 1000; // 60 min

/** Create a session; returns the raw token (only its SHA-256 is stored). */
export function createSession(db: DB, clock: Clock, userId: string): { token: string; expiresAt: Date } {
  const token = randomBase64Url(32); // 256 bits from the CSPRNG
  const now = clock();
  const expiresAt = new Date(now.getTime() + SESSION_ABSOLUTE_MS);
  run(
    db,
    `INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at)
     VALUES ($h, $u, $now, $now, $exp)`,
    { h: sha256Hex(token), u: userId, now: now.toISOString(), exp: expiresAt.toISOString() },
  );
  return { token, expiresAt };
}

interface SessionRow {
  token_hash: string;
  last_seen_at: string;
  expires_at: string;
  id: string;
  email: string;
  display_name: string;
  role: Role;
  organization_id: string | null;
}

/**
 * Resolve a token to a user, enforcing absolute AND idle expiry server-side.
 * Expired sessions are deleted. Sliding idle window is refreshed on use.
 */
export function resolveSession(db: DB, clock: Clock, token: string): AuthUser | null {
  const hash = sha256Hex(token);
  const row = getOne<SessionRow>(
    db,
    `SELECT s.token_hash, s.last_seen_at, s.expires_at, u.id, u.email, u.display_name, u.role, u.organization_id
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $h`,
    { h: hash },
  );
  if (!row) return null;
  const now = clock();
  const idleExpired = now.getTime() - new Date(row.last_seen_at).getTime() > SESSION_IDLE_MS;
  if (now >= new Date(row.expires_at) || idleExpired) {
    run(db, "DELETE FROM sessions WHERE token_hash = $h", { h: hash });
    return null;
  }
  run(db, "UPDATE sessions SET last_seen_at = $now WHERE token_hash = $h", { now: now.toISOString(), h: hash });
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    organizationId: row.organization_id,
  };
}

export function deleteSession(db: DB, token: string): void {
  run(db, "DELETE FROM sessions WHERE token_hash = $h", { h: sha256Hex(token) });
}

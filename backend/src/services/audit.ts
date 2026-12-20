import { randomUUID } from "node:crypto";
import { getAll, run, type DB } from "../db/database.js";
import type { AuthUser, Clock } from "../types.js";

export type AuditAction =
  | "LOGIN_SUCCESS"
  | "LOGIN_FAILURE"
  | "LOGOUT"
  | "CREDENTIAL_ISSUED"
  | "CREDENTIAL_REVOKED"
  | "PRIVATE_DATA_VIEWED"
  | "ANCHOR_REQUESTED"
  | "ANCHOR_STATUS_CHECKED"
  | "GRANT_CREATED"
  | "GRANT_REVOKED"
  | "PRESENTATION_ACCESSED"
  | "VERIFICATION_PERFORMED"
  | "ACCESS_DENIED";

export type AuditOutcome = "SUCCESS" | "DENIED" | "FAILURE";

export interface AuditEntry {
  actor: AuthUser | null;
  action: AuditAction;
  outcome: AuditOutcome;
  targetType?: "credential" | "grant" | "verification" | "session";
  targetId?: string;
  /** Student whose data the event concerns (scopes the student's access history). */
  subjectStudentId?: string;
  /** Clinic that issued the credential the event concerns (stored for forensics; not used to widen clinic visibility). */
  issuerOrgId?: string;
}

/**
 * Append an audit event. Only identifiers and enums are stored — by design there is
 * no free-text field, so medical data, emails or secrets cannot leak into the log.
 */
export function audit(db: DB, clock: Clock, e: AuditEntry): void {
  run(
    db,
    `INSERT INTO audit_logs (id, timestamp, actor_user_id, actor_role, actor_org_id, action, target_type, target_id,
                             outcome, subject_student_id, issuer_org_id)
     VALUES ($id, $ts, $actorId, $role, $org, $action, $tt, $tid, $outcome, $student, $issuer)`,
    {
      id: randomUUID(),
      ts: clock().toISOString(),
      actorId: e.actor?.id ?? null,
      role: e.actor?.role ?? null,
      org: e.actor?.organizationId ?? null,
      action: e.action,
      tt: e.targetType ?? null,
      tid: e.targetId ?? null,
      outcome: e.outcome,
      student: e.subjectStudentId ?? null,
      issuer: e.issuerOrgId ?? null,
    },
  );
}

interface AuditRow {
  id: string;
  timestamp: string;
  actor_user_id: string | null;
  actor_role: string | null;
  org_name: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  outcome: string;
}

/** Role-scoped audit history (docs/api.md §4.9). */
export function listAuditEvents(db: DB, user: AuthUser, limit: number) {
  let where: string;
  const params: Record<string, string | number> = { limit };
  if (user.role === "student") {
    where = "a.subject_student_id = $me OR a.actor_user_id = $me";
    params.me = user.id;
  } else if (user.role === "clinic") {
    // Only actions performed by the clinic's own staff. The clinic must NOT learn which
    // universities a student shared the credential with (data minimization).
    where = "a.actor_org_id = $org";
    params.org = user.organizationId!;
  } else {
    where = "a.actor_org_id = $org";
    params.org = user.organizationId!;
  }
  const rows = getAll<AuditRow>(
    db,
    `SELECT a.id, a.timestamp, a.actor_user_id, a.actor_role, o.name AS org_name, a.action, a.target_type,
            a.target_id, a.outcome
       FROM audit_logs a LEFT JOIN organizations o ON o.id = a.actor_org_id
      WHERE ${where}
      ORDER BY a.timestamp DESC, a.rowid DESC
      LIMIT $limit`,
    params,
  );
  return rows.map((r) => ({
    id: r.id,
    timestamp: r.timestamp,
    actor: r.actor_user_id ? { id: r.actor_user_id, role: r.actor_role, organizationName: r.org_name } : null,
    action: r.action,
    targetType: r.target_type,
    targetId: r.target_id,
    outcome: r.outcome,
  }));
}

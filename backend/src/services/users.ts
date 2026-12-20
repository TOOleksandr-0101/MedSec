import { getAll, getOne, type DB } from "../db/database.js";
import type { AuthUser } from "../types.js";

export interface OrganizationRef {
  id: string;
  name: string;
  type: "clinic" | "university";
}

export function getOrganization(db: DB, id: string | null): OrganizationRef | null {
  if (!id) return null;
  return getOne<OrganizationRef>(db, "SELECT id, name, type FROM organizations WHERE id = $id", { id }) ?? null;
}

export function listOrganizations(db: DB, type?: "clinic" | "university"): OrganizationRef[] {
  return type
    ? getAll<OrganizationRef>(db, "SELECT id, name, type FROM organizations WHERE type = $type ORDER BY name", { type })
    : getAll<OrganizationRef>(db, "SELECT id, name, type FROM organizations ORDER BY name");
}

/** User shape from docs/api.md §2.1 (never includes the password hash). */
export function serializeUser(db: DB, user: AuthUser) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    organization: getOrganization(db, user.organizationId),
  };
}

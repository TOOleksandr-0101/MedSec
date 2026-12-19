/**
 * Synthetic demo organizations and accounts (docs/api.md §7).
 * Fixed IDs keep issuer key files valid across database resets.
 * No real persons, institutions, or medical records.
 */
export const SEED_ORGS = [
  { id: "11111111-1111-4111-8111-111111111111", name: "Synthetic City Clinic No. 1", type: "clinic" },
  { id: "22222222-2222-4222-8222-222222222222", name: "Demo Technical University", type: "university" },
  { id: "33333333-3333-4333-8333-333333333333", name: "Other Demo University", type: "university" },
] as const;

export const SEED_USERS = [
  {
    id: "aaaaaaaa-0000-4000-8000-000000000001",
    email: "clinic@medsec.demo",
    displayName: "Dr. Demo Clinician",
    role: "clinic",
    organizationId: SEED_ORGS[0].id,
  },
  {
    id: "aaaaaaaa-0000-4000-8000-000000000002",
    email: "student@medsec.demo",
    displayName: "Aigerim Demo",
    role: "student",
    organizationId: null,
  },
  {
    id: "aaaaaaaa-0000-4000-8000-000000000003",
    email: "student2@medsec.demo",
    displayName: "Nurlan Sample",
    role: "student",
    organizationId: null,
  },
  {
    id: "aaaaaaaa-0000-4000-8000-000000000004",
    email: "university@medsec.demo",
    displayName: "Admissions Officer (Demo Technical University)",
    role: "university",
    organizationId: SEED_ORGS[1].id,
  },
  {
    id: "aaaaaaaa-0000-4000-8000-000000000005",
    email: "university2@medsec.demo",
    displayName: "Admissions Officer (Other Demo University)",
    role: "university",
    organizationId: SEED_ORGS[2].id,
  },
] as const;

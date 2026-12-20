export type Role = "clinic" | "student" | "university";
export interface Organization {
  id: string;
  name: string;
  type: "clinic" | "university";
}
export interface User {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  organization: Organization | null;
}
export const claimNames = [
  "holderName",
  "dateOfBirth",
  "fitForStudy",
  "vaccinationsUpToDate",
  "physicalActivityGroup",
] as const;
export type ClaimName = (typeof claimNames)[number];
export const mandatoryClaims: readonly ClaimName[] = [
  "holderName",
  "fitForStudy",
];
export const claimLabels: Record<ClaimName, string> = {
  holderName: "Full name",
  dateOfBirth: "Date of birth",
  fitForStudy: "Fitness for study",
  vaccinationsUpToDate: "Vaccination status",
  physicalActivityGroup: "Physical activity group",
};
export interface Claims {
  holderName: string;
  dateOfBirth: string;
  fitForStudy: boolean;
  vaccinationsUpToDate: boolean;
  physicalActivityGroup: "main" | "preparatory" | "special";
}
export type RecordStatus = "active" | "expired" | "revoked";
export interface Anchor {
  status: "not_registered" | "submitted" | "confirmed" | "failed";
  mode: "simulation" | "zcash-testnet" | "zcash-mainnet" | null;
  network: string | null;
  txid: string | null;
  confirmations: number | null;
  blockHeight: number | null;
  blockTime: string | null;
  requestedAt: string | null;
  lastCheckedAt: string | null;
  explorerUrl: string | null;
}
export interface Credential {
  id: string;
  type: "MEDICAL_FITNESS_CERTIFICATE";
  status: RecordStatus;
  issuer: Organization;
  student: { id: string; displayName: string };
  issuedAt: string;
  expiresAt: string;
  revokedAt: string | null;
  revocationReason: string | null;
  claims: Claims;
  commitment: string;
  signature: { algorithm: string; keyId: string; value: string };
  blockchain: Anchor;
  hasPrivateData: boolean;
}
export interface PrivateData {
  diagnosisCodes: string[];
  clinicalNotes: string;
  examiningPhysician: string;
}
export interface Grant {
  id: string;
  credentialId: string;
  credentialType: string;
  student: { id: string; displayName: string };
  university: Organization;
  disclosedClaims: ClaimName[];
  status: RecordStatus;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
}
export interface Presentation {
  format: "medsec-presentation-v1";
  grantId: string;
  credential: {
    payload: Record<string, unknown>;
    signature: { algorithm: string; keyId: string; value: string };
  };
  disclosures: { name: string; value: unknown; salt: string }[];
  anchor?: { network: string | null; txid: string | null };
}
export type CheckStatus =
  "PASS" | "FAIL" | "UNAVAILABLE" | "SIMULATED" | "SKIPPED";
export interface Verification {
  id: string;
  verifiedAt: string;
  grantId: string;
  credentialId: string;
  result: "VALID" | "INVALID" | "INDETERMINATE";
  checks: { name: string; status: CheckStatus; detail: string }[];
  verifiedClaims: Partial<Claims> | null;
  blockchain: {
    mode: string | null;
    network: string | null;
    txid: string | null;
    confirmations: number;
  } | null;
}
export interface AuditEvent {
  id: string;
  timestamp: string;
  actor: { id: string; role: Role; organizationName: string | null } | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  outcome: string;
}
export interface Health {
  status: string;
  blockchain: {
    reachable: boolean;
    mode: string | null;
    network: string | null;
  };
}
export function displayValue(value: unknown): string {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (value == null) return "Not provided";
  return String(value);
}
export function modifiedPresentation(original: Presentation): Presentation {
  const copy = structuredClone(original);
  const claim = copy.disclosures.find((item) => item.name === "fitForStudy");
  if (!claim || typeof claim.value !== "boolean")
    throw new Error("This presentation does not contain a fitness claim.");
  claim.value = !claim.value;
  return copy;
}

import type { Session, TestContext } from "./helpers.js";
import { DAY } from "./helpers.js";

/** Synthetic credential request (no real patient data). */
export function credentialRequest(ctx: TestContext, overrides: Record<string, unknown> = {}) {
  return {
    studentEmail: "student@medsec.demo",
    type: "MEDICAL_FITNESS_CERTIFICATE",
    expiresAt: new Date(ctx.now.getTime() + 365 * DAY).toISOString(),
    claims: {
      holderName: "Aigerim Demo",
      dateOfBirth: "2007-03-14",
      fitForStudy: true,
      vaccinationsUpToDate: true,
      physicalActivityGroup: "special",
    },
    privateData: {
      diagnosisCodes: ["J45.0"],
      clinicalNotes: "SYNTHETIC-SECRET-NOTE: mild intermittent asthma, controlled.",
      examiningPhysician: "Dr. Demo Physician",
    },
    ...overrides,
  };
}

export const SECRET_MARKERS = ["SYNTHETIC-SECRET-NOTE", "J45.0", "Dr. Demo Physician"];

export async function issueCredential(ctx: TestContext, clinic: Session, overrides: Record<string, unknown> = {}) {
  const res = await clinic.post("/api/credentials", credentialRequest(ctx, overrides));
  if (res.status !== 201) throw new Error(`issue failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data.credential;
}

/** Issue + anchor + confirm (with the fake blockchain). */
export async function issueAnchoredCredential(ctx: TestContext, clinic: Session) {
  const credential = await issueCredential(ctx, clinic);
  const a = await clinic.post(`/api/credentials/${credential.id}/anchor`);
  if (a.status !== 202) throw new Error(`anchor failed: ${a.status} ${JSON.stringify(a.body)}`);
  return credential;
}

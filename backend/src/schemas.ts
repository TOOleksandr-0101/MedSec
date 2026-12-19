import { z } from "zod";

/**
 * Request schemas (docs/api.md). All objects are .strict(): unknown fields are rejected,
 * which prevents mass-assignment (e.g. a client sending "issuerOrgId" or "role").
 */

export const CREDENTIAL_TYPE = "MEDICAL_FITNESS_CERTIFICATE" as const;

export const CLAIM_NAMES = [
  "holderName",
  "dateOfBirth",
  "fitForStudy",
  "vaccinationsUpToDate",
  "physicalActivityGroup",
] as const;
export type ClaimName = (typeof CLAIM_NAMES)[number];

/** Disclosure policy (docs/api.md §2.3): these claims must always be disclosed. */
export const MANDATORY_CLAIMS: readonly ClaimName[] = ["holderName", "fitForStudy"];

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
  .refine((s) => {
    const d = new Date(`${s}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
  }, "Invalid calendar date");

const nfc = (s: string) => s.normalize("NFC");

/**
 * Value schemas WITHOUT transformations — used during verification, where the
 * disclosed value must be checked exactly as signed (no trimming/normalization).
 */
export const claimValueSchemas = {
  holderName: z.string().min(1).max(120),
  dateOfBirth: isoDate,
  fitForStudy: z.boolean(),
  vaccinationsUpToDate: z.boolean(),
  physicalActivityGroup: z.enum(["main", "preparatory", "special"]),
} satisfies Record<ClaimName, z.ZodType>;

/** Issuance schema: strings are trimmed and NFC-normalized BEFORE digests are computed (§3.1). */
export const issueClaimsSchema = z
  .object({
    holderName: z.string().trim().min(1).max(120).transform(nfc),
    dateOfBirth: isoDate,
    fitForStudy: z.boolean(),
    vaccinationsUpToDate: z.boolean(),
    physicalActivityGroup: z.enum(["main", "preparatory", "special"]),
  })
  .strict();
export type Claims = z.infer<typeof issueClaimsSchema>;

export const privateDataSchema = z
  .object({
    diagnosisCodes: z
      .array(z.string().regex(/^[A-TV-Z][0-9]{2}(\.[0-9A-Z]{1,4})?$/, "Expected an ICD-10 code, e.g. J45.0"))
      .max(20),
    clinicalNotes: z.string().max(4000).transform(nfc),
    examiningPhysician: z.string().trim().min(1).max(120).transform(nfc),
  })
  .strict();
export type PrivateData = z.infer<typeof privateDataSchema>;

export const loginSchema = z
  .object({
    email: z.email().max(254),
    password: z.string().min(1).max(256),
  })
  .strict();

export const issueCredentialSchema = z
  .object({
    studentEmail: z.email().max(254),
    type: z.literal(CREDENTIAL_TYPE),
    expiresAt: z.iso.datetime(),
    claims: issueClaimsSchema,
    privateData: privateDataSchema,
  })
  .strict();

export const revokeCredentialSchema = z
  .object({ reason: z.enum(["ISSUED_IN_ERROR", "SUPERSEDED", "STATUS_CHANGED", "OTHER"]) })
  .strict();

export const emptyBodySchema = z.object({}).strict();

export const createGrantSchema = z
  .object({
    credentialId: z.uuid(),
    universityId: z.uuid(),
    disclosedClaims: z
      .array(z.enum(CLAIM_NAMES))
      .min(1)
      .refine((a) => new Set(a).size === a.length, "Claims must be unique")
      .refine((a) => MANDATORY_CLAIMS.every((m) => a.includes(m)), {
        message: `Mandatory claims must be disclosed: ${MANDATORY_CLAIMS.join(", ")}`,
      }),
    durationDays: z.number().int().min(1).max(90),
  })
  .strict();

export const statusQuerySchema = z.object({ status: z.enum(["active", "expired", "revoked"]).optional() }).strict();

export const orgQuerySchema = z.object({ type: z.enum(["clinic", "university"]).optional() }).strict();

export const auditQuerySchema = z
  .object({ limit: z.coerce.number().int().min(1).max(200).default(50) })
  .strict();

export const idParamSchema = z.object({ id: z.uuid() });

/**
 * Presentation submitted for verification (docs/api.md §2.7). Only the *shape* is validated
 * here; every cryptographic and policy check happens in the verification service.
 * Disclosure values are z.unknown() on purpose: a wrong value type must produce an
 * INVALID verification result, not a 400.
 */
export const presentationSchema = z
  .object({
    format: z.literal("medsec-presentation-v1"),
    grantId: z.uuid(),
    credential: z
      .object({
        payload: z.record(z.string(), z.unknown()),
        signature: z
          .object({
            algorithm: z.string().max(32),
            keyId: z.string().max(64),
            value: z.string().max(256),
          })
          .strict(),
      })
      .strict(),
    disclosures: z
      .array(
        z
          .object({
            name: z.string().max(64),
            value: z.unknown(),
            salt: z.string().max(64),
          })
          .strict(),
      )
      .max(CLAIM_NAMES.length * 2),
    anchor: z
      .object({ network: z.string().max(32).nullable(), txid: z.string().max(128).nullable() })
      .strict()
      .optional(),
  })
  .strict();
export type Presentation = z.infer<typeof presentationSchema>;

export const verifyRequestSchema = z.object({ presentation: presentationSchema }).strict();

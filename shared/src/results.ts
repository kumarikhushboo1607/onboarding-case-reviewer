import { z } from "zod";
import { RiskIndicatorsSchema } from "./case";
import { SyntheticIdSchema, longText, shortText } from "./common";

export const DecisionSchema = z.enum(["APPROVE", "REJECT", "REFER"]);
export type Decision = z.infer<typeof DecisionSchema>;

export const EvidenceSchema = z
  .object({
    path: shortText,
    value: z.union([longText, z.number(), z.boolean(), z.null()]),
  })
  .strict();

export const FindingSchema = z
  .object({
    code: shortText,
    severity: z.enum(["info", "warning", "critical"]),
    message: longText,
    evidence: z.array(EvidenceSchema).max(20),
  })
  .strict();
export type Finding = z.infer<typeof FindingSchema>;

const resultFields = {
  findings: z.array(FindingSchema).max(50),
  confidence: z.number().min(0).max(1),
};

export const RequiredDocumentSchema = z.enum([
  "identity_document",
  "proof_of_address",
  "company_registration",
]);
export type RequiredDocument = z.infer<typeof RequiredDocumentSchema>;

export const DocumentCompletenessResultSchema = z
  .object({
    ...resultFields,
    missing: z.array(RequiredDocumentSchema).max(3),
    expired: z.array(SyntheticIdSchema).max(20),
  })
  .strict();
export type DocumentCompletenessResult = z.infer<typeof DocumentCompletenessResultSchema>;

export const IdentityFieldSchema = z.enum(["name", "dateOfBirth", "address"]);
export type IdentityField = z.infer<typeof IdentityFieldSchema>;

export const IdentityConsistencyResultSchema = z
  .object({
    ...resultFields,
    mismatches: z
      .array(
        z
          .object({ field: IdentityFieldSchema, profilePath: shortText, documentPath: shortText })
          .strict(),
      )
      .max(50),
    underage: z.boolean(),
  })
  .strict();
export type IdentityConsistencyResult = z.infer<typeof IdentityConsistencyResultSchema>;

export const RiskLevelSchema = z.enum(["low", "medium", "high"]);
export type RiskLevel = z.infer<typeof RiskLevelSchema>;

export const RiskIndicatorResultSchema = z
  .object({
    ...resultFields,
    score: z.number().int().min(0).max(100),
    level: RiskLevelSchema,
    drivers: z.array(RiskIndicatorsSchema.keyof()).max(5),
  })
  .strict();
export type RiskIndicatorResult = z.infer<typeof RiskIndicatorResultSchema>;

export const RecommendationResultSchema = z
  .object({
    ...resultFields,
    decision: DecisionSchema,
    reasons: z
      .array(z.object({ findingCode: shortText, explanation: longText }).strict())
      .min(1)
      .max(50),
    summary: longText,
  })
  .strict();
export type RecommendationResult = z.infer<typeof RecommendationResultSchema>;

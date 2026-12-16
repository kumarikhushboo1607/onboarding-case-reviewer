import { z } from "zod";
import { longText, shortText } from "./common";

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

export const DocumentCompletenessResultSchema = z.object(resultFields).strict();
export type DocumentCompletenessResult = z.infer<typeof DocumentCompletenessResultSchema>;

export const IdentityConsistencyResultSchema = z.object(resultFields).strict();
export type IdentityConsistencyResult = z.infer<typeof IdentityConsistencyResultSchema>;

export const RiskIndicatorResultSchema = z.object(resultFields).strict();
export type RiskIndicatorResult = z.infer<typeof RiskIndicatorResultSchema>;

export const RecommendationResultSchema = z
  .object({
    ...resultFields,
    decision: DecisionSchema,
    reasons: z
      .array(z.object({ findingCode: shortText, explanation: longText }).strict())
      .max(50),
    summary: longText,
  })
  .strict();
export type RecommendationResult = z.infer<typeof RecommendationResultSchema>;

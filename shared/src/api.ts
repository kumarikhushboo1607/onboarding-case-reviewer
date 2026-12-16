import { z } from "zod";
import { AgentNameSchema } from "./case";
import { longText, shortText } from "./common";
import { DecisionSchema, FindingSchema, RecommendationResultSchema } from "./results";
import { AgentStepSchema, AutonomyModeSchema, RunSchema } from "./run";

export const CreateRunRequestSchema = z.object({ mode: AutonomyModeSchema }).strict();
export type CreateRunRequest = z.infer<typeof CreateRunRequestSchema>;

export const HumanDecisionRequestSchema = z
  .object({
    /** Who decided. Self-declared until the API has authentication. */
    actor: z.string().trim().min(1).max(100),
    decision: DecisionSchema,
    reason: z.string().trim().min(1).max(1000),
  })
  .strict();
export type HumanDecisionRequest = z.infer<typeof HumanDecisionRequestSchema>;

/** One call to the model, as stored in agent_steps.trace. */
export const LlmCallTraceSchema = z
  .object({
    maskedPrompt: z
      .object({
        decision: DecisionSchema,
        reasons: RecommendationResultSchema.shape.reasons,
      })
      .strict(),
    masked: z.record(shortText, z.number()),
    response: longText.nullable(),
    outputGuard: z.object({ passed: z.boolean(), violations: z.array(longText).max(100) }).strict().nullable(),
  })
  .strict();
export type LlmCallTrace = z.infer<typeof LlmCallTraceSchema>;

export const SourcedFindingSchema = z
  .object({ source: z.union([AgentNameSchema, z.literal("security")]), finding: FindingSchema })
  .strict();
export type SourcedFinding = z.infer<typeof SourcedFindingSchema>;

/**
 * An audit event as the API returns it. Looser than AuditEventSchema on purpose, so that
 * a tampered event can still be displayed.
 */
export const AuditEventViewSchema = z
  .object({
    id: shortText,
    runId: shortText.nullable(),
    ts: shortText,
    actor: shortText,
    eventType: shortText,
    detail: z.unknown(),
    prevHash: shortText,
    hash: shortText,
  })
  .strict();
export type AuditEventView = z.infer<typeof AuditEventViewSchema>;

export const RunDetailSchema = z
  .object({
    run: RunSchema,
    steps: z.array(AgentStepSchema),
    findings: z.array(SourcedFindingSchema),
    auditEvents: z.array(AuditEventViewSchema),
  })
  .strict();
export type RunDetail = z.infer<typeof RunDetailSchema>;

export const ChainVerificationSchema = z.discriminatedUnion("valid", [
  z.object({ valid: z.literal(true), brokenAtEventId: z.null() }).strict(),
  z.object({ valid: z.literal(false), brokenAtEventId: shortText }).strict(),
]);
export type ChainVerification = z.infer<typeof ChainVerificationSchema>;

export const ApiErrorSchema = z.object({
  error: longText,
  issues: z.array(z.object({ path: shortText, message: longText })).optional(),
});

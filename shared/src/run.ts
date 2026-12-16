import { z } from "zod";
import { SyntheticIdSchema, isoDateTime, longText, shortText } from "./common";

export const AutonomyModeSchema = z.enum(["HUMAN_APPROVAL_REQUIRED", "EXCEPTION_ONLY"]);
export type AutonomyMode = z.infer<typeof AutonomyModeSchema>;

export const RunStatusSchema = z.enum([
  "PENDING",
  "RUNNING",
  "AWAITING_APPROVAL",
  "COMPLETED",
  "FAILED",
]);
export type RunStatus = z.infer<typeof RunStatusSchema>;

export const StepStatusSchema = z.enum(["PENDING", "RUNNING", "SUCCEEDED", "FAILED", "SKIPPED"]);
export type StepStatus = z.infer<typeof StepStatusSchema>;

export const AuditEventSchema = z
  .object({
    id: SyntheticIdSchema,
    at: isoDateTime,
    type: shortText,
    actor: z.enum(["system", "agent", "action_gate", "human"]),
    caseId: SyntheticIdSchema,
    runId: SyntheticIdSchema.optional(),
    message: longText,
  })
  .strict();
export type AuditEvent = z.infer<typeof AuditEventSchema>;

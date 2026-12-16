import { z } from "zod";
import { AgentNameSchema } from "./case";
import { SyntheticIdSchema, isoDateTime, longText, shortText } from "./common";
import { DecisionSchema } from "./results";

export const AutonomyModeSchema = z.enum(["HUMAN_APPROVAL_REQUIRED", "EXCEPTION_ONLY"]);
export type AutonomyMode = z.infer<typeof AutonomyModeSchema>;

export const RunStatusSchema = z.enum([
  "PENDING",
  "RUNNING",
  "AWAITING_HUMAN",
  /** The ActionGate executed the action with no human involved. */
  "AUTO_COMPLETED",
  /** Closed by a human decision. */
  "COMPLETED",
  "FAILED",
]);
export type RunStatus = z.infer<typeof RunStatusSchema>;

/** The only actions the ActionGate may execute. */
export const ActionSchema = z.enum(["ACTIVATE_ACCOUNT", "REJECT_APPLICATION", "REQUEST_MORE_INFO"]);
export type Action = z.infer<typeof ActionSchema>;

export const StepStatusSchema = z.enum(["PENDING", "RUNNING", "SUCCEEDED", "FAILED", "SKIPPED"]);
export type StepStatus = z.infer<typeof StepStatusSchema>;

export const ActorSchema = z.enum(["system", "agent", "action_gate", "human"]);
export type Actor = z.infer<typeof ActorSchema>;

export const AuditEventInputSchema = z
  .object({
    runId: SyntheticIdSchema.nullable(),
    actor: ActorSchema,
    eventType: z.string().max(100).regex(/^[a-z][a-z_.]*$/),
    detail: z
      .record(shortText, z.json())
      .refine((value) => JSON.stringify(value).length <= 10_000, "detail is too large"),
  })
  .strict();
export type AuditEventInput = z.infer<typeof AuditEventInputSchema>;

export const AuditEventSchema = AuditEventInputSchema.extend({
  id: SyntheticIdSchema,
  ts: isoDateTime,
  prevHash: z.string().max(64),
  hash: z.string().max(64),
}).strict();
export type AuditEvent = z.infer<typeof AuditEventSchema>;

const jsonPayload = z
  .json()
  .refine((value) => JSON.stringify(value).length <= 100_000, "JSON payload is too large");

export const RunSchema = z
  .object({
    id: SyntheticIdSchema,
    caseId: SyntheticIdSchema,
    autonomyMode: AutonomyModeSchema,
    status: RunStatusSchema,
    decision: DecisionSchema.nullable(),
    confidence: z.number().min(0).max(1).nullable(),
    finalAction: ActionSchema.nullable(),
    createdAt: isoDateTime,
    completedAt: isoDateTime.nullable(),
  })
  .strict();
export type Run = z.infer<typeof RunSchema>;

export const RunUpdateSchema = RunSchema.pick({
  status: true,
  decision: true,
  confidence: true,
  finalAction: true,
})
  .partial()
  .strict();
export type RunUpdate = z.infer<typeof RunUpdateSchema>;

export const AgentStepSchema = z
  .object({
    id: SyntheticIdSchema,
    runId: SyntheticIdSchema,
    agentName: AgentNameSchema,
    attempt: z.number().int().min(1),
    status: StepStatusSchema,
    fieldsShared: z.array(shortText).max(100),
    input: jsonPayload,
    output: jsonPayload.nullable(),
    error: longText.nullable(),
    /** For LLM calls: the masked prompt and the output check. */
    trace: jsonPayload.nullable(),
    startedAt: isoDateTime,
    finishedAt: isoDateTime.nullable(),
  })
  .strict();
export type AgentStep = z.infer<typeof AgentStepSchema>;

export const StepOutcomeSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("SUCCEEDED"), output: jsonPayload }).strict(),
  z.object({ status: z.literal("FAILED"), error: longText }).strict(),
]);
export type StepOutcome = z.infer<typeof StepOutcomeSchema>;

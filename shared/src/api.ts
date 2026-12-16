import { z } from "zod";
import { DecisionSchema } from "./results";
import { AutonomyModeSchema } from "./run";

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

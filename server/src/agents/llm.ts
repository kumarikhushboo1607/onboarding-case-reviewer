import { DecisionSchema, RecommendationResultSchema } from "@ocr/shared";
import { z } from "zod";

/** Only the decision and the reasons reach the model, never case data. */
export const SummaryRequestSchema = z
  .object({ decision: DecisionSchema, reasons: RecommendationResultSchema.shape.reasons })
  .strict();
export type SummaryRequest = z.infer<typeof SummaryRequestSchema>;

export const SummarySchema = z.string().trim().min(1).max(2000);

export interface LlmClient {
  /** Writes a plain-English summary. It has no say in the decision. */
  summarize(request: SummaryRequest, signal: AbortSignal): Promise<string>;
}

const VERDICT = {
  APPROVE: "approve this application",
  REJECT: "reject this application, subject to human review",
  REFER: "refer this application to a human reviewer",
} as const;

export class MockLlmClient implements LlmClient {
  async summarize({ decision, reasons }: SummaryRequest): Promise<string> {
    return [`Recommendation: ${VERDICT[decision]}.`, ...reasons.map((reason) => reason.explanation)].join(" ");
  }
}

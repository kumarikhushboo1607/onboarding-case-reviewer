import { SummaryRequestSchema, SummarySchema, type LlmClient, type SummaryRequest } from "../agents/llm";
import { outputGuard, templateSummary } from "./output-guard";
import { piiMasker, type KnownPii } from "./pii-masker";

export type LlmCallTrace = {
  /** Exactly what the model was sent. */
  maskedPrompt: SummaryRequest;
  masked: Record<string, number>;
  /** The model's reply, masked too. Null if the call threw. */
  response: string | null;
  outputGuard: { passed: boolean; violations: string[] } | null;
};

/**
 * The only LLM access agents get (AgentContext.llm). It masks PII before every call,
 * applies outputGuard to every reply, and keeps a trace of both. The raw client and the
 * known PII are private, so neither step can be skipped.
 */
export class SafeLlmClient {
  private readonly traces: LlmCallTrace[] = [];

  constructor(
    private readonly inner: LlmClient,
    private readonly known: readonly KnownPii[],
  ) {}

  get calls(): readonly LlmCallTrace[] {
    return this.traces;
  }

  async summarize(request: SummaryRequest, signal: AbortSignal): Promise<string> {
    const { decision, reasons } = SummaryRequestSchema.parse(request);
    const explanations = reasons.map((r) => r.explanation);
    const prompt = piiMasker(explanations, this.known);
    const maskedPrompt = SummaryRequestSchema.parse({
      decision,
      reasons: reasons.map((r, i) => ({ findingCode: r.findingCode, explanation: prompt.masked[i] ?? "" })),
    });
    const trace: LlmCallTrace = { maskedPrompt, masked: prompt.counts, response: null, outputGuard: null };
    this.traces.push(trace);

    const reply = await this.inner.summarize(maskedPrompt, signal);
    // Masked together with the prompt so shared values keep the same tokens.
    const both = piiMasker([...explanations, reply], this.known);
    const response = both.masked.at(-1) ?? "";
    const valid = SummarySchema.safeParse(response);
    const guard = valid.success
      ? outputGuard(valid.data, maskedPrompt)
      : { ok: false, violations: ["summary is empty or too long"] };

    trace.masked = both.counts;
    trace.response = response.slice(0, 2000);
    trace.outputGuard = { passed: guard.ok, violations: guard.violations };
    return guard.ok && valid.success ? valid.data : templateSummary(maskedPrompt);
  }
}

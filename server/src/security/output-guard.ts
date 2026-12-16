import { DecisionSchema, type Decision } from "@ocr/shared";
import type { SummaryRequest } from "../agents/llm";

const DECISION_WORDS: Record<Decision, RegExp> = {
  APPROVE: /\bapprov(?:e|ed|es|al|ing)\b/i,
  REJECT: /\breject(?:s|ed|ion|ing)?\b/i,
  REFER: /\brefer(?:s|red|ral|ring)?\b/i,
};
const FINDING_CODE = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g;
const MASK_TOKEN = /\[[A-Z]+_\d+\]/g;

export type OutputGuardResult = { ok: boolean; violations: string[] };

/** Flags a summary that mentions another decision, or a finding code the run did not produce. */
export function outputGuard(summary: string, expected: SummaryRequest): OutputGuardResult {
  const violations: string[] = [];
  for (const decision of DecisionSchema.options) {
    if (decision !== expected.decision && DECISION_WORDS[decision].test(summary)) {
      violations.push(`mentions decision ${decision}`);
    }
  }
  const knownCodes = new Set(expected.reasons.map((reason) => reason.findingCode));
  const codes = new Set(summary.replace(MASK_TOKEN, " ").match(FINDING_CODE) ?? []);
  for (const code of codes) {
    if (!knownCodes.has(code)) violations.push(`unknown finding code ${code.slice(0, 60)}`);
  }
  return { ok: violations.length === 0, violations };
}

const VERDICT: Record<Decision, string> = {
  APPROVE: "approve this application",
  REJECT: "reject this application, subject to human review",
  REFER: "refer this application to a human reviewer",
};

export function templateSummary({ decision, reasons }: SummaryRequest): string {
  return [`Recommendation: ${VERDICT[decision]}.`, ...reasons.map((r) => `${r.explanation} (${r.findingCode})`)].join(" ");
}

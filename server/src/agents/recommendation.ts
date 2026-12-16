import {
  AgentNameSchema,
  DocumentCompletenessResultSchema,
  FindingSchema,
  IdentityConsistencyResultSchema,
  RecommendationResultSchema,
  RiskIndicatorResultSchema,
  type Decision,
  type Finding,
  type RecommendationResult,
  type RiskIndicatorResult,
} from "@ocr/shared";
import { z } from "zod";
import { BaseAgent, type AgentContext } from "./agent";
import { SummaryRequestSchema, SummarySchema } from "./llm";

export const RecommendationInputSchema = z
  .object({
    completeness: DocumentCompletenessResultSchema.nullable(),
    identity: IdentityConsistencyResultSchema.nullable(),
    risk: RiskIndicatorResultSchema.nullable(),
    failedAgents: z.array(AgentNameSchema).max(4),
    securityFindings: z.array(FindingSchema).max(20),
  })
  .strict()
  .superRefine((input, ctx) => {
    for (const name of ["completeness", "identity", "risk"] as const) {
      if (input[name] === null && !input.failedAgents.includes(name)) {
        ctx.addIssue({ code: "custom", path: [name], message: "missing result for an agent not marked failed" });
      }
    }
  });
type Input = z.infer<typeof RecommendationInputSchema>;

const IDENTITY_BLOCKERS = ["NAME_MISMATCH", "DOB_MISMATCH", "ADDRESS_MISMATCH", "UNDERAGE"];
const DOCUMENT_BLOCKERS = ["DOC_MISSING", "DOC_EXPIRED"];

function riskLevelFinding(risk: RiskIndicatorResult): Finding {
  return {
    code: `RISK_LEVEL_${risk.level.toUpperCase()}`,
    severity: risk.level === "high" ? "critical" : "warning",
    message: `The risk score is ${risk.score} out of 100 (${risk.level}).`,
    evidence: [{ path: "risk.score", value: risk.score }],
  };
}

type Verdict = { decision: Decision; confidence: number; findings: Finding[] };

/** The rules, in order. The first that applies decides. */
function decide({ completeness, identity, risk, failedAgents, securityFindings }: Input): Verdict {
  if (failedAgents.length > 0 || !completeness || !identity || !risk) {
    const findings = failedAgents.map((name): Finding => ({
      code: "AGENT_FAILED",
      severity: "critical",
      message: `The ${name} check failed, so its result is unavailable.`,
      evidence: [{ path: "failedAgents", value: name }],
    }));
    return { decision: "REFER", confidence: 0.5, findings };
  }
  if (securityFindings.length > 0) {
    return { decision: "REFER", confidence: 0.5, findings: securityFindings };
  }
  if (risk.drivers.includes("sanctionsMatch")) {
    return {
      decision: "REJECT",
      confidence: 0.95,
      findings: [riskLevelFinding(risk), ...risk.findings.filter((f) => f.code === "RISK_SANCTIONS_MATCH")],
    };
  }
  const blocking = [
    ...completeness.findings.filter((f) => DOCUMENT_BLOCKERS.includes(f.code)),
    ...identity.findings.filter((f) => IDENTITY_BLOCKERS.includes(f.code)),
    ...(risk.level === "high" ? [riskLevelFinding(risk), ...risk.findings] : []),
  ];
  if (blocking.length > 0) return { decision: "REFER", confidence: 0.85, findings: blocking };
  if (risk.level === "medium") return { decision: "REFER", confidence: 0.6, findings: [riskLevelFinding(risk), ...risk.findings] };

  const passed: Finding = {
    code: "ALL_CHECKS_PASSED",
    severity: "info",
    message: "Documents are complete, identity is consistent and risk is low.",
    evidence: [{ path: "risk.score", value: risk.score }],
  };
  const confidence = Math.min(0.9, completeness.confidence, identity.confidence, risk.confidence);
  return { decision: "APPROVE", confidence, findings: [passed] };
}

export class RecommendationAgent extends BaseAgent<Input, RecommendationResult> {
  readonly name = "recommendation";
  readonly goal = "Recommend APPROVE, REJECT or REFER from the other agents' results.";
  /** No case fields: it sees only other agents' results and the security findings. */
  readonly dataScope = [];
  readonly inputSchema = RecommendationInputSchema;
  readonly outputSchema = RecommendationResultSchema;

  protected async evaluate(input: Input, ctx: AgentContext): Promise<RecommendationResult> {
    const { decision, confidence, findings } = decide(input);
    const reasons = findings.map((f) => ({ findingCode: f.code, explanation: f.message }));
    const request = SummaryRequestSchema.parse({ decision, reasons });
    const summary = SummarySchema.parse(await ctx.llm.summarize(request, ctx.signal));
    return { findings, confidence, decision, reasons, summary };
  }
}

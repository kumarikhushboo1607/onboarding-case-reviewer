import type {
  AgentName,
  AutonomyMode,
  DocumentCompletenessResult,
  IdentityConsistencyResult,
  RecommendationResult,
  RiskIndicatorResult,
  Run,
} from "@ocr/shared";
import type { z } from "zod";
import type { Agent } from "../agents/agent";
import { DocumentCompletenessAgent, type DocumentCompletenessInputSchema } from "../agents/document-completeness";
import { IdentityConsistencyAgent, type IdentityConsistencyInputSchema } from "../agents/identity-consistency";
import { MockLlmClient, type LlmClient } from "../agents/llm";
import { RecommendationAgent, type RecommendationInputSchema } from "../agents/recommendation";
import { RiskIndicatorAgent, type RiskIndicatorInputSchema } from "../agents/risk-indicator";
import { appendAuditEvent } from "../db/audit";
import { getCase } from "../db/cases";
import type { Db } from "../db/db";
import { createRun, getRun, updateRun } from "../db/runs";
import { finishStep, startStep } from "../db/steps";
import { injectionGuard } from "../security/injection-guard";
import { knownPiiFrom, type KnownPii } from "../security/pii-masker";
import { SafeLlmClient } from "../security/safe-llm-client";
import { syntheticGuard } from "../security/synthetic-guard";
import { ActionGate, type GateOutcome } from "./action-gate";
import { pickFields } from "./scope";

export type Agents = {
  completeness: Agent<z.infer<typeof DocumentCompletenessInputSchema>, DocumentCompletenessResult>;
  identity: Agent<z.infer<typeof IdentityConsistencyInputSchema>, IdentityConsistencyResult>;
  risk: Agent<z.infer<typeof RiskIndicatorInputSchema>, RiskIndicatorResult>;
  recommendation: Agent<z.infer<typeof RecommendationInputSchema>, RecommendationResult>;
};

export type SupervisorOptions = {
  timeoutMs?: number;
  maxAttempts?: number;
  now?: () => Date;
  /** The raw model client. Agents only ever see it wrapped in a SafeLlmClient. */
  llm?: LlmClient;
  agents?: Partial<Agents>;
};

export type ReviewOutcome = GateOutcome & { run: Run; failedAgents: AgentName[] };

type RunContext = {
  runId: string;
  simulateFailure: AgentName | undefined;
  failedAgents: AgentName[];
  knownPii: KnownPii[];
};

async function withTimeout<T>(ms: number, task: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`timed out after ${ms} ms`));
    }, ms);
  });
  try {
    return await Promise.race([Promise.resolve().then(() => task(controller.signal)), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export class Supervisor {
  private readonly agents: Agents;
  private readonly gate: ActionGate;
  private readonly llm: LlmClient;
  private readonly timeoutMs: number;
  private readonly maxAttempts: number;
  private readonly now: () => Date;

  constructor(
    private readonly db: Db,
    options: SupervisorOptions = {},
  ) {
    this.agents = {
      completeness: new DocumentCompletenessAgent(),
      identity: new IdentityConsistencyAgent(),
      risk: new RiskIndicatorAgent(),
      recommendation: new RecommendationAgent(),
      ...options.agents,
    };
    this.gate = new ActionGate(db);
    this.llm = options.llm ?? new MockLlmClient();
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.maxAttempts = options.maxAttempts ?? 2;
    this.now = options.now ?? (() => new Date());
  }

  async review(caseId: string, mode: AutonomyMode): Promise<ReviewOutcome> {
    // getCase validates the stored case against OnboardingCaseSchema.
    const onboardingCase = getCase(this.db, caseId);
    if (!onboardingCase) throw new Error(`unknown case ${caseId}`);
    const runId = createRun(this.db, caseId, mode).id;

    try {
      updateRun(this.db, runId, "system", { status: "RUNNING" });

      const synthetic = syntheticGuard(onboardingCase);
      if (!synthetic.ok) {
        this.guardHit(runId, "guard.synthetic", { violations: synthetic.violations });
        throw new Error("case is not synthetic");
      }
      const injection = injectionGuard(onboardingCase);
      if (injection) this.guardHit(runId, "guard.injection", { evidence: injection.evidence });
      const securityFindings = injection ? [injection] : [];

      const ctx: RunContext = {
        runId,
        simulateFailure: onboardingCase.simulateFailure,
        failedAgents: [],
        knownPii: knownPiiFrom(onboardingCase),
      };
      const scoped = <I, O>(agent: Agent<I, O>) => {
        const { value, shared } = pickFields(onboardingCase, agent.dataScope);
        return this.attempt(agent, value, shared, ctx);
      };

      const completeness = await scoped(this.agents.completeness);
      const identity = await scoped(this.agents.identity);
      const risk = await scoped(this.agents.risk);
      const recommendation = await this.attempt(
        this.agents.recommendation,
        { completeness, identity, risk, failedAgents: [...ctx.failedAgents], securityFindings },
        [],
        ctx,
      );

      const outcome = this.gate.decide({
        runId,
        mode,
        recommendation,
        riskLevel: risk?.level ?? null,
        failedAgents: ctx.failedAgents,
        securityFindingCount: securityFindings.length,
      });
      const run = getRun(this.db, runId);
      if (!run) throw new Error(`run ${runId} disappeared`);
      return { ...outcome, run, failedAgents: ctx.failedAgents };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      appendAuditEvent(this.db, { runId, actor: "system", eventType: "run.failed", detail: { error: message.slice(0, 2000) } });
      updateRun(this.db, runId, "system", { status: "FAILED" });
      throw error;
    }
  }

  /** Up to maxAttempts tries, each a separate agent_steps row. Returns null in degraded mode. */
  private async attempt<I, O>(
    agent: Agent<I, O>,
    input: Record<string, unknown>,
    fieldsShared: string[],
    ctx: RunContext,
  ): Promise<O | null> {
    for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
      const llm = new SafeLlmClient(this.llm, ctx.knownPii);
      const step = startStep(this.db, { runId: ctx.runId, agentName: agent.name, fieldsShared, input });
      const trace = () => (llm.calls.length > 0 ? { trace: [...llm.calls] } : {});
      try {
        const output = await withTimeout(this.timeoutMs, (signal) => {
          if (ctx.simulateFailure === agent.name) {
            throw new Error(`simulated failure of the ${agent.name} agent (demo only)`);
          }
          return agent.run(input, { now: this.now(), signal, llm });
        });
        finishStep(this.db, step.id, { status: "SUCCEEDED", output, ...trace() });
        this.logLlmGuards(ctx.runId, step.id, llm);
        return output;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        finishStep(this.db, step.id, { status: "FAILED", error: message.slice(0, 2000), ...trace() });
        this.logLlmGuards(ctx.runId, step.id, llm);
      }
    }
    ctx.failedAgents.push(agent.name);
    appendAuditEvent(this.db, {
      runId: ctx.runId,
      actor: "system",
      eventType: "run.degraded",
      detail: { agentName: agent.name, attempts: this.maxAttempts },
    });
    return null;
  }

  /** Counts and violation labels only: the audit log never holds the masked values. */
  private logLlmGuards(runId: string, stepId: string, llm: SafeLlmClient): void {
    for (const call of llm.calls) {
      if (Object.keys(call.masked).length > 0) {
        this.guardHit(runId, "guard.pii_masked", { stepId, counts: call.masked });
      }
      if (call.outputGuard && !call.outputGuard.passed) {
        this.guardHit(runId, "guard.output", { stepId, violations: call.outputGuard.violations });
      }
    }
  }

  private guardHit(runId: string, eventType: string, detail: Record<string, z.core.util.JSONType>): void {
    appendAuditEvent(this.db, { runId, actor: "system", eventType, detail });
  }
}

import {
  ActionSchema,
  AgentNameSchema,
  AutonomyModeSchema,
  RecommendationResultSchema,
  RiskLevelSchema,
  SyntheticIdSchema,
  HumanDecisionRequestSchema,
  type Action,
  type Decision,
  type HumanDecisionRequest,
  type Run,
  type RunUpdate,
} from "@ocr/shared";
import { z } from "zod";
import { appendAuditEvent } from "../db/audit";
import type { Db } from "../db/db";
import { getRun, updateRun } from "../db/runs";

export const GateInputSchema = z
  .object({
    runId: SyntheticIdSchema,
    mode: AutonomyModeSchema,
    recommendation: RecommendationResultSchema.nullable(),
    riskLevel: RiskLevelSchema.nullable(),
    failedAgents: z.array(AgentNameSchema).max(4),
    securityFindingCount: z.number().int().min(0),
  })
  .strict();
export type GateInput = z.infer<typeof GateInputSchema>;

export type GateOutcome = {
  proposedAction: Action | null;
  executedAction: Action | null;
  /** Every reason the action was held for a human. Empty only when it executed. */
  guards: string[];
};

const ACTION_FOR: Record<Decision, Action> = {
  APPROVE: "ACTIVATE_ACCOUNT",
  REJECT: "REJECT_APPLICATION",
  REFER: "REQUEST_MORE_INFO",
};

const AUTO_EXECUTABLE: readonly Action[] = ["ACTIVATE_ACCOUNT"];
const MIN_CONFIDENCE = 0.8;

export class RunNotAwaitingHumanError extends Error {
  constructor(runId: string) {
    super(`run ${runId} is not awaiting a human decision`);
  }
}

/** Plain code, no AI. The only component that executes actions. */
export class ActionGate {
  constructor(private readonly db: Db) {}

  decide(input: GateInput): GateOutcome {
    const { runId, mode, recommendation, riskLevel, failedAgents, securityFindingCount } =
      GateInputSchema.parse(input);
    const proposedAction = recommendation ? ACTION_FOR[recommendation.decision] : null;

    const guards: string[] = [];
    if (mode !== "EXCEPTION_ONLY") guards.push("HUMAN_APPROVAL_MODE");
    if (!recommendation) guards.push("NO_RECOMMENDATION");
    if (recommendation?.decision === "REJECT") guards.push("REJECTION_NEEDS_HUMAN");
    if (recommendation?.decision === "REFER") guards.push("REFERRED");
    if (recommendation && recommendation.confidence < MIN_CONFIDENCE) guards.push("LOW_CONFIDENCE");
    if (riskLevel !== "low") guards.push("RISK_NOT_LOW");
    if (failedAgents.length > 0) guards.push("AGENT_FAILED");
    if (securityFindingCount > 0) guards.push("SECURITY_FINDING");
    if (proposedAction && !AUTO_EXECUTABLE.includes(proposedAction)) guards.push("ACTION_NOT_AUTO_EXECUTABLE");

    const decision = { decision: recommendation?.decision ?? null, confidence: recommendation?.confidence ?? null };
    if (guards.length === 0 && proposedAction) {
      this.execute(runId, proposedAction, "AUTO_COMPLETED", decision);
      return { proposedAction, executedAction: proposedAction, guards };
    }

    this.db
      .transaction(() => {
        appendAuditEvent(this.db, {
          runId,
          actor: "action_gate",
          eventType: "gate.held",
          detail: { proposedAction, guards },
        });
        updateRun(this.db, runId, "action_gate", { status: "AWAITING_HUMAN", ...decision });
      })
      .immediate();
    return { proposedAction, executedAction: null, guards };
  }

  /**
   * Executes a human's decision and closes the run. The run keeps the agents'
   * recommendation in decision and confidence; finalAction records what the human did.
   */
  decideByHuman(runId: string, request: HumanDecisionRequest): Run {
    const { actor, decision, reason } = HumanDecisionRequestSchema.parse(request);
    const run = this.db
      .transaction(() => {
        if (getRun(this.db, runId)?.status !== "AWAITING_HUMAN") return null;
        appendAuditEvent(this.db, {
          runId,
          actor: "human",
          eventType: "human.decision",
          detail: { actor, decision, reason },
        });
        this.execute(runId, ACTION_FOR[decision], "COMPLETED");
        return getRun(this.db, runId) ?? null;
      })
      .immediate();
    if (run) return run;
    // Written outside the transaction so the guard hit survives the throw.
    appendAuditEvent(this.db, {
      runId,
      actor: "action_gate",
      eventType: "gate.blocked",
      detail: { reason: "NOT_AWAITING_HUMAN", actor, decision },
    });
    throw new RunNotAwaitingHumanError(runId);
  }

  private execute(
    runId: string,
    action: unknown,
    status: "AUTO_COMPLETED" | "COMPLETED",
    changes: RunUpdate = {},
  ): void {
    const allowed = ActionSchema.safeParse(action);
    if (!allowed.success) {
      // Written outside any transaction so the guard hit survives the throw.
      appendAuditEvent(this.db, {
        runId,
        actor: "action_gate",
        eventType: "gate.blocked",
        detail: { action: String(action).slice(0, 200) },
      });
      throw new Error("action is not on the allowlist");
    }
    this.db
      .transaction(() => {
        appendAuditEvent(this.db, {
          runId,
          actor: "action_gate",
          eventType: "action.executed",
          detail: { action: allowed.data },
        });
        updateRun(this.db, runId, "action_gate", { status, finalAction: allowed.data, ...changes });
      })
      .immediate();
  }
}

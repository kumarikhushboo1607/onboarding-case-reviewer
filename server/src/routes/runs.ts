import {
  FindingSchema,
  HumanDecisionRequestSchema,
  SyntheticIdSchema,
  type AgentName,
  type AgentStep,
  type Finding,
  type Run,
} from "@ocr/shared";
import { Router } from "express";
import { z } from "zod";
import { listAuditEvents, verifyAuditChain } from "../db/audit";
import type { Db } from "../db/db";
import { getRun } from "../db/runs";
import { listSteps } from "../db/steps";
import { parseRequest, RequestError } from "../http/errors";
import { ActionGate, RunNotAwaitingHumanError } from "../orchestrator/action-gate";

const OutputSchema = z.looseObject({ findings: z.array(FindingSchema) });
const RecommendationStepInputSchema = z.looseObject({ securityFindings: z.array(FindingSchema) });

type SourcedFinding = { source: AgentName | "security"; finding: Finding };

/** Each distinct finding once, attributed to whoever raised it first. */
function findingsFrom(steps: AgentStep[]): SourcedFinding[] {
  const seen = new Map<string, SourcedFinding>();
  const add = (source: SourcedFinding["source"], findings: Finding[]) => {
    for (const finding of findings) {
      const key = JSON.stringify(finding);
      if (!seen.has(key)) seen.set(key, { source, finding });
    }
  };
  for (const step of steps) {
    const input = RecommendationStepInputSchema.safeParse(step.input);
    if (step.agentName === "recommendation" && input.success) add("security", input.data.securityFindings);
    const output = OutputSchema.safeParse(step.output);
    if (output.success) add(step.agentName, output.data.findings);
  }
  return [...seen.values()];
}

export function runsRouter(db: Db): Router {
  const router = Router();
  const gate = new ActionGate(db);

  const findRun = (rawId: string): Run => {
    const run = getRun(db, parseRequest(SyntheticIdSchema, rawId));
    if (!run) throw new RequestError(404, "Run not found");
    return run;
  };

  router.get("/:id", (req, res) => {
    const run = findRun(req.params.id);
    const steps = listSteps(db, run.id);
    res.json({ run, steps, findings: findingsFrom(steps), auditEvents: listAuditEvents(db, run.id) });
  });

  router.get("/:id/audit/verify", (req, res) => {
    res.json(verifyAuditChain(db, findRun(req.params.id).id));
  });

  router.post("/:id/decision", (req, res) => {
    const run = findRun(req.params.id);
    const request = parseRequest(HumanDecisionRequestSchema, req.body);
    try {
      res.json({ run: gate.decideByHuman(run.id, request) });
    } catch (error) {
      if (error instanceof RunNotAwaitingHumanError) {
        throw new RequestError(409, "Run is not awaiting a human decision");
      }
      throw error;
    }
  });

  return router;
}

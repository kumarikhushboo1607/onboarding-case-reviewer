import {
  AgentStepSchema,
  StepOutcomeSchema,
  type AgentName,
  type AgentStep,
  type StepOutcome,
} from "@ocr/shared";
import { z } from "zod";
import { appendAuditEvent } from "./audit";
import type { Db } from "./db";
import { nextId } from "./ids";

const SELECT = `SELECT id, run_id AS runId, agent_name AS agentName, attempt, status,
  fields_shared AS fieldsShared, input_json AS input, output_json AS output, error,
  started_at AS startedAt, finished_at AS finishedAt FROM agent_steps`;

const RowSchema = z.looseObject({
  fieldsShared: z.string(),
  input: z.string(),
  output: z.string().nullable(),
});

function toStep(row: unknown): AgentStep {
  const { fieldsShared, input, output, ...rest } = RowSchema.parse(row);
  return AgentStepSchema.parse({
    ...rest,
    fieldsShared: JSON.parse(fieldsShared),
    input: JSON.parse(input),
    output: output === null ? null : JSON.parse(output),
  });
}

export function listSteps(db: Db, runId: string): AgentStep[] {
  return db.prepare(`${SELECT} WHERE run_id = ? ORDER BY rowid`).all(runId).map(toStep);
}

/** Records a RUNNING step. The attempt number counts up per run and agent. */
export function startStep(
  db: Db,
  step: { runId: string; agentName: AgentName; fieldsShared: string[]; input: unknown },
): AgentStep {
  return db
    .transaction(() => {
      const previous = db
        .prepare("SELECT COUNT(*) FROM agent_steps WHERE run_id = ? AND agent_name = ?")
        .pluck()
        .get(step.runId, step.agentName);
      const started = AgentStepSchema.parse({
        ...step,
        id: nextId(db, "agent_steps", "STEP"),
        attempt: Number(previous) + 1,
        status: "RUNNING",
        output: null,
        error: null,
        startedAt: new Date().toISOString(),
        finishedAt: null,
      });
      db.prepare(
        `INSERT INTO agent_steps
         (id, run_id, agent_name, attempt, status, fields_shared, input_json, started_at)
         VALUES (@id, @runId, @agentName, @attempt, @status, @fieldsShared, @input, @startedAt)`,
      ).run({
        ...started,
        fieldsShared: JSON.stringify(started.fieldsShared),
        input: JSON.stringify(started.input),
      });
      appendAuditEvent(db, {
        runId: started.runId,
        actor: "system",
        eventType: "step.started",
        detail: {
          stepId: started.id,
          agentName: started.agentName,
          attempt: started.attempt,
          fieldsShared: started.fieldsShared,
        },
      });
      return started;
    })
    .immediate();
}

export function finishStep(db: Db, id: string, outcome: StepOutcome): AgentStep {
  const result = StepOutcomeSchema.parse(outcome);
  return db
    .transaction(() => {
      const row = db.prepare(`${SELECT} WHERE id = ?`).get(id);
      const current = row === undefined ? undefined : toStep(row);
      if (current?.status !== "RUNNING") throw new Error(`step ${id} is not running`);
      const finished = AgentStepSchema.parse({
        ...current,
        ...result,
        finishedAt: new Date().toISOString(),
      });
      db.prepare(
        `UPDATE agent_steps SET status = @status, output_json = @output, error = @error,
         finished_at = @finishedAt WHERE id = @id`,
      ).run({
        ...finished,
        output: finished.output === null ? null : JSON.stringify(finished.output),
      });
      appendAuditEvent(db, {
        runId: finished.runId,
        actor: "agent",
        eventType: "step.finished",
        detail: { stepId: id, status: finished.status },
      });
      return finished;
    })
    .immediate();
}

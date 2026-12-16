import {
  AgentStepSchema,
  StepOutcomeSchema,
  type AgentName,
  type AgentStep,
} from "@ocr/shared";
import { z } from "zod";
import { appendAuditEvent } from "./audit";
import type { Db } from "./db";
import { nextId } from "./ids";

const SELECT = `SELECT id, run_id AS runId, agent_name AS agentName, attempt, status,
  fields_shared AS fieldsShared, input_json AS input, output_json AS output, error,
  trace_json AS trace,   started_at AS startedAt, finished_at AS finishedAt FROM agent_steps`;

const RowSchema = z.looseObject({
  fieldsShared: z.string(),
  input: z.string(),
  output: z.string().nullable(),
  trace: z.string().nullable(),
});

const fromJson = (text: string | null): unknown => (text === null ? null : JSON.parse(text));
const toJson = (value: unknown): string | null => (value === null ? null : JSON.stringify(value));

function toStep(row: unknown): AgentStep {
  const { fieldsShared, input, output, trace, ...rest } = RowSchema.parse(row);
  return AgentStepSchema.parse({
    ...rest,
    fieldsShared: JSON.parse(fieldsShared),
    input: JSON.parse(input),
    output: fromJson(output),
    trace: fromJson(trace),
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
        trace: null,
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

/** The outcome is validated here, so the output may come straight from an agent. */
export type StepOutcomeInput = (
  | { status: "SUCCEEDED"; output: unknown }
  | { status: "FAILED"; error: string }
) & { trace?: unknown };

export function finishStep(db: Db, id: string, outcome: StepOutcomeInput): AgentStep {
  const { trace, ...rest } = outcome;
  const result = StepOutcomeSchema.parse(rest);
  return db
    .transaction(() => {
      const row = db.prepare(`${SELECT} WHERE id = ?`).get(id);
      const current = row === undefined ? undefined : toStep(row);
      if (current?.status !== "RUNNING") throw new Error(`step ${id} is not running`);
      const finished = AgentStepSchema.parse({
        ...current,
        ...result,
        trace: trace ?? null,
        finishedAt: new Date().toISOString(),
      });
      db.prepare(
        `UPDATE agent_steps SET status = @status, output_json = @output, error = @error,
         trace_json = @trace, finished_at = @finishedAt WHERE id = @id`,
      ).run({
        ...finished,
        output: toJson(finished.output),
        trace: toJson(finished.trace),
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

import {
  RunSchema,
  RunUpdateSchema,
  type Actor,
  type AutonomyMode,
  type Run,
  type RunUpdate,
} from "@ocr/shared";
import { appendAuditEvent } from "./audit";
import type { Db } from "./db";
import { nextId } from "./ids";

const SELECT = `SELECT id, case_id AS caseId, autonomy_mode AS autonomyMode, status, decision,
  confidence, final_action AS finalAction, created_at AS createdAt, completed_at AS completedAt
  FROM runs`;

export function getRun(db: Db, id: string): Run | undefined {
  const row = db.prepare(`${SELECT} WHERE id = ?`).get(id);
  return row === undefined ? undefined : RunSchema.parse(row);
}

export function createRun(db: Db, caseId: string, autonomyMode: AutonomyMode): Run {
  return db
    .transaction(() => {
      const run = RunSchema.parse({
        id: nextId(db, "runs", "RUN"),
        caseId,
        autonomyMode,
        status: "PENDING",
        decision: null,
        confidence: null,
        finalAction: null,
        createdAt: new Date().toISOString(),
        completedAt: null,
      });
      db.prepare(
        `INSERT INTO runs (id, case_id, autonomy_mode, status, created_at)
         VALUES (@id, @caseId, @autonomyMode, @status, @createdAt)`,
      ).run(run);
      appendAuditEvent(db, {
        runId: run.id,
        actor: "system",
        eventType: "run.created",
        detail: { caseId, autonomyMode },
      });
      return run;
    })
    .immediate();
}

/** Fields left out of the update keep their value. */
export function updateRun(db: Db, id: string, actor: Actor, update: RunUpdate): Run {
  const changes = RunUpdateSchema.parse(update);
  return db
    .transaction(() => {
      const current = getRun(db, id);
      if (!current) throw new Error(`unknown run ${id}`);
      const finished = ["AUTO_COMPLETED", "COMPLETED", "FAILED"].includes(changes.status ?? "");
      const next = RunSchema.parse({
        ...current,
        ...changes,
        completedAt: finished ? (current.completedAt ?? new Date().toISOString()) : current.completedAt,
      });
      db.prepare(
        `UPDATE runs SET status = @status, decision = @decision, confidence = @confidence,
         final_action = @finalAction, completed_at = @completedAt WHERE id = @id`,
      ).run(next);
      appendAuditEvent(db, {
        runId: id,
        actor,
        eventType: "run.updated",
        detail: { from: current.status, ...changes },
      });
      return next;
    })
    .immediate();
}

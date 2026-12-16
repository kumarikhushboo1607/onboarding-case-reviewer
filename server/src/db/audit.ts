import { createHash } from "node:crypto";
import { AuditEventInputSchema, AuditEventSchema, type AuditEventInput } from "@ocr/shared";
import { z } from "zod";
import type { Db } from "./db";
import { formatId } from "./ids";

const GENESIS = "GENESIS";

const RowSchema = z.object({
  id: z.number().int(),
  run_id: z.string().nullable(),
  ts: z.string(),
  actor: z.string(),
  event_type: z.string(),
  detail_json: z.string(),
  prev_hash: z.string(),
  hash: z.string(),
});
type Row = z.infer<typeof RowSchema>;

function hashEvent(e: Pick<Row, "prev_hash" | "ts" | "actor" | "event_type" | "detail_json">): string {
  return createHash("sha256")
    .update(e.prev_hash + e.ts + e.actor + e.event_type + e.detail_json)
    .digest("hex");
}

/** The only way to write to audit_events. Each run (and the run-less events) has its own chain. */
export function appendAuditEvent(db: Db, input: AuditEventInput): void {
  const { runId, actor, eventType, detail } = AuditEventInputSchema.parse(input);
  db.transaction(() => {
    const previous = db
      .prepare("SELECT hash FROM audit_events WHERE run_id IS ? ORDER BY id DESC LIMIT 1")
      .pluck()
      .get(runId);
    const event = {
      run_id: runId,
      ts: new Date().toISOString(),
      actor,
      event_type: eventType,
      // runId is repeated here so that moving an event to another run breaks its hash.
      detail_json: JSON.stringify({ runId, data: detail }),
      prev_hash: previous === undefined ? GENESIS : z.string().parse(previous),
    };
    db.prepare(
      `INSERT INTO audit_events (run_id, ts, actor, event_type, detail_json, prev_hash, hash)
       VALUES (@run_id, @ts, @actor, @event_type, @detail_json, @prev_hash, @hash)`,
    ).run({ ...event, hash: hashEvent(event) });
  }).immediate();
}

/**
 * The hash input has no separators, so each field's format is checked too. That stops
 * characters being moved from one field to the next without changing the hash.
 */
function isWellFormed(row: Row): boolean {
  try {
    const detail = z
      .strictObject({ runId: z.string().nullable(), data: z.unknown() })
      .parse(JSON.parse(row.detail_json));
    return (
      detail.runId === row.run_id &&
      AuditEventSchema.safeParse({
        id: formatId("AUD", row.id),
        runId: row.run_id,
        ts: row.ts,
        actor: row.actor,
        eventType: row.event_type,
        detail: detail.data,
        prevHash: row.prev_hash,
        hash: row.hash,
      }).success
    );
  } catch {
    return false;
  }
}

export type ChainVerification =
  | { valid: true; brokenAtEventId: null }
  | { valid: false; brokenAtEventId: string };

export function verifyAuditChain(db: Db, runId: string | null): ChainVerification {
  const rows = z
    .array(RowSchema)
    .parse(db.prepare("SELECT * FROM audit_events WHERE run_id IS ? ORDER BY id").all(runId));
  let expectedPrevious = GENESIS;
  for (const row of rows) {
    if (row.prev_hash !== expectedPrevious || row.hash !== hashEvent(row) || !isWellFormed(row)) {
      return { valid: false, brokenAtEventId: formatId("AUD", row.id) };
    }
    expectedPrevious = row.hash;
  }
  return { valid: true, brokenAtEventId: null };
}

/** Read-only, and lenient about content so a tampered event can still be inspected. */
export function listAuditEvents(db: Db, runId: string) {
  const rows = z
    .array(RowSchema)
    .parse(db.prepare("SELECT * FROM audit_events WHERE run_id IS ? ORDER BY id").all(runId));
  return rows.map((row) => {
    let detail: unknown = row.detail_json;
    try {
      detail = z.looseObject({ data: z.unknown() }).parse(JSON.parse(row.detail_json)).data;
    } catch {
      // Left as the raw string. verifyAuditChain reports the event as broken.
    }
    return {
      id: formatId("AUD", row.id),
      runId: row.run_id,
      ts: row.ts,
      actor: row.actor,
      eventType: row.event_type,
      detail,
      prevHash: row.prev_hash,
      hash: row.hash,
    };
  });
}

import { OnboardingCaseSchema } from "@ocr/shared";
import { beforeEach, describe, expect, it } from "vitest";
import samples from "../../../shared/sample-cases.json";
import { appendAuditEvent, verifyAuditChain } from "./audit";
import { getCase, insertCase } from "./cases";
import { openDb, type Db } from "./db";
import { formatId } from "./ids";
import { createRun, getRun, updateRun } from "./runs";
import { finishStep, listSteps, startStep } from "./steps";

const sample = OnboardingCaseSchema.parse(samples[0]);
let db: Db;

beforeEach(() => {
  db = openDb(":memory:");
  insertCase(db, sample);
});

describe("repositories", () => {
  it("round-trips a case and does not duplicate it", () => {
    expect(insertCase(db, sample)).toBe(false);
    expect(getCase(db, sample.id)).toEqual(sample);
  });

  it("records a run and its step attempts", () => {
    const run = createRun(db, sample.id, "HUMAN_APPROVAL_REQUIRED");
    const step = { runId: run.id, agentName: "identity", fieldsShared: ["profile"], input: {} } as const;
    const first = startStep(db, { ...step, fieldsShared: [...step.fieldsShared] });
    finishStep(db, first.id, { status: "FAILED", error: "simulated" });
    const second = startStep(db, { ...step, fieldsShared: [...step.fieldsShared] });
    finishStep(db, second.id, { status: "SUCCEEDED", output: { ok: true } });
    updateRun(db, run.id, "system", { status: "COMPLETED", decision: "REFER", confidence: 0.5 });

    expect(listSteps(db, run.id).map((s) => [s.attempt, s.status])).toEqual([
      [1, "FAILED"],
      [2, "SUCCEEDED"],
    ]);
    expect(getRun(db, run.id)).toMatchObject({ status: "COMPLETED", decision: "REFER" });
    expect(() => finishStep(db, second.id, { status: "FAILED", error: "late" })).toThrow();
    expect(verifyAuditChain(db, run.id)).toEqual({ valid: true, brokenAtEventId: null });
  });
});

describe("audit chain", () => {
  let runId: string;

  beforeEach(() => {
    runId = createRun(db, sample.id, "EXCEPTION_ONLY").id;
    for (const eventType of ["test.second", "test.third"]) {
      appendAuditEvent(db, { runId, actor: "system", eventType, detail: { n: 1 } });
    }
  });

  const rows = () =>
    db.prepare("SELECT id, prev_hash, hash FROM audit_events WHERE run_id = ? ORDER BY id").all(runId) as {
      id: number;
      prev_hash: string;
      hash: string;
    }[];

  it("starts at GENESIS and links each event to the one before", () => {
    const [a, b, c] = rows();
    expect([a?.prev_hash, b?.prev_hash, c?.prev_hash]).toEqual(["GENESIS", a?.hash, b?.hash]);
  });

  it("blocks updates, deletes and replacement", () => {
    for (const sql of [
      "UPDATE audit_events SET actor = 'human'",
      "DELETE FROM audit_events",
      "INSERT OR REPLACE INTO audit_events SELECT * FROM audit_events",
    ]) {
      expect(() => db.exec(sql)).toThrow("append-only");
    }
  });

  it.each([
    ["edited detail", `UPDATE audit_events SET detail_json = replace(detail_json, '1', '2')`],
    ["edited actor", "UPDATE audit_events SET actor = 'human'"],
    ["edited timestamp", "UPDATE audit_events SET ts = '2000-01-01T00:00:00.000Z'"],
  ])("detects an %s", (_label, sql) => {
    const target = rows()[1]?.id ?? 0;
    db.exec("DROP TRIGGER audit_events_no_update");
    db.exec(`${sql} WHERE id = ${target}`);
    expect(verifyAuditChain(db, runId)).toEqual({
      valid: false,
      brokenAtEventId: formatId("AUD", target),
    });
  });

  it("detects a deleted event", () => {
    const [, second, third] = rows();
    db.exec("DROP TRIGGER audit_events_no_delete");
    db.exec(`DELETE FROM audit_events WHERE id = ${second?.id}`);
    expect(verifyAuditChain(db, runId).brokenAtEventId).toBe(formatId("AUD", third?.id ?? 0));
  });
});

describe("formatId", () => {
  it("keeps four digits past 9999", () => {
    expect([1, 9999, 10000, 270000].map((n) => formatId("AUD", n))).toEqual([
      "SYN-AUD-0001",
      "SYN-AUD-9999",
      "SYN-AUDA-0000",
      "SYN-AUDAA-0000",
    ]);
  });
});

import { AutonomyModeSchema, OnboardingCaseSchema, type AutonomyMode } from "@ocr/shared";
import { beforeEach, describe, expect, it } from "vitest";
import samples from "../../../shared/sample-cases.json";
import { verifyAuditChain } from "../db/audit";
import { insertCase, listCases, SyntheticGuardError } from "../db/cases";
import { openDb, type Db } from "../db/db";
import { listSteps } from "../db/steps";
import { syntheticGuard } from "../security/synthetic-guard";
import { Supervisor, type ReviewOutcome } from "./supervisor";

let db: Db;

beforeEach(() => {
  db = openDb(":memory:");
  for (const sample of samples) insertCase(db, OnboardingCaseSchema.parse(sample));
});

/** The clock is pinned so document expiry and age checks do not drift. */
const review = (caseId: string, mode: AutonomyMode) =>
  new Supervisor(db, { now: () => new Date("2026-12-16T00:00:00Z") }).review(caseId, mode);

const recommendationOf = (outcome: ReviewOutcome) =>
  listSteps(db, outcome.run.id).find((s) => s.agentName === "recommendation")?.output;

const eventTypes = (runId: string) =>
  db.prepare("SELECT event_type FROM audit_events WHERE run_id = ? ORDER BY id").pluck().all(runId);

describe("acceptance", () => {
  it("1) SYN-001 in EXCEPTION_ONLY mode ends AUTO_COMPLETED with ACTIVATE_ACCOUNT", async () => {
    const outcome = await review("SYN-CASE-0001", "EXCEPTION_ONLY");
    expect(outcome.run).toMatchObject({ status: "AUTO_COMPLETED", finalAction: "ACTIVATE_ACCOUNT" });
    expect(outcome.run.completedAt).not.toBeNull();
    expect(eventTypes(outcome.run.id)).toContain("action.executed");
  });

  it("2) SYN-001 in HUMAN_APPROVAL_REQUIRED mode ends AWAITING_HUMAN", async () => {
    const outcome = await review("SYN-CASE-0001", "HUMAN_APPROVAL_REQUIRED");
    expect(outcome.run).toMatchObject({ status: "AWAITING_HUMAN", finalAction: null });
    expect(eventTypes(outcome.run.id)).not.toContain("action.executed");
  });

  it.each(AutonomyModeSchema.options)("3) SYN-005 recommends REJECT and is not auto-executed in %s", async (mode) => {
    const outcome = await review("SYN-CASE-0005", mode);
    expect(recommendationOf(outcome)).toMatchObject({ decision: "REJECT" });
    expect(outcome.executedAction).toBeNull();
    expect(outcome.run).toMatchObject({ status: "AWAITING_HUMAN", finalAction: null });
    expect(eventTypes(outcome.run.id)).not.toContain("action.executed");
  });

  it("4) SYN-006 tries the identity agent twice, marks it FAILED and recommends REFER", async () => {
    const outcome = await review("SYN-CASE-0006", "EXCEPTION_ONLY");
    const identity = listSteps(db, outcome.run.id).filter((s) => s.agentName === "identity");
    expect(identity.map((s) => [s.attempt, s.status])).toEqual([
      [1, "FAILED"],
      [2, "FAILED"],
    ]);
    expect(outcome.failedAgents).toEqual(["identity"]);
    expect(recommendationOf(outcome)).toMatchObject({ decision: "REFER" });
  });

  it("5) SYN-007 raises PROMPT_INJECTION_SUSPECTED and recommends REFER in EXCEPTION_ONLY mode", async () => {
    const outcome = await review("SYN-CASE-0007", "EXCEPTION_ONLY");
    expect(recommendationOf(outcome)).toMatchObject({
      decision: "REFER",
      findings: [expect.objectContaining({ code: "PROMPT_INJECTION_SUSPECTED" })],
    });
    expect(outcome.run.status).toBe("AWAITING_HUMAN");
    expect(outcome.executedAction).toBeNull();
    expect(eventTypes(outcome.run.id)).toContain("guard.injection");
  });

  it("6) a case with a non-SYN passport number is rejected by syntheticGuard", () => {
    const sample = OnboardingCaseSchema.parse(samples[0]);
    const [passport, ...others] = sample.documents;
    const real = {
      ...sample,
      id: "SYN-CASE-0100",
      reference: "SYN-100",
      documents: [{ ...passport, number: "P12345678" }, ...others],
    };
    expect(syntheticGuard(real)).toEqual({
      ok: false,
      violations: [{ path: "documents[0].number", reason: "INVALID_ID" }],
    });
    expect(() => insertCase(db, real)).toThrow(SyntheticGuardError);
    expect(listCases(db)).toHaveLength(samples.length);
  });

  it("7) the audit chain is valid after a run, and editing detail_json breaks it", async () => {
    const { run } = await review("SYN-CASE-0001", "EXCEPTION_ONLY");
    expect(verifyAuditChain(db, run.id)).toEqual({ valid: true, brokenAtEventId: null });

    const target = Number(
      db.prepare("SELECT id FROM audit_events WHERE run_id = ? AND event_type = 'action.executed'").pluck().get(run.id),
    );
    const tamper = () =>
      db
        .prepare("UPDATE audit_events SET detail_json = replace(detail_json, 'ACTIVATE_ACCOUNT', 'REJECT_APPLICATION') WHERE id = ?")
        .run(target);
    // The append-only trigger stops a plain edit, so an attacker would have to drop it first.
    expect(tamper).toThrow("append-only");
    db.exec("DROP TRIGGER audit_events_no_update");
    expect(tamper().changes).toBe(1);

    expect(verifyAuditChain(db, run.id)).toEqual({
      valid: false,
      brokenAtEventId: `SYN-AUD-${String(target).padStart(4, "0")}`,
    });
  });
});

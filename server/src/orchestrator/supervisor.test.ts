import { DocumentCompletenessResultSchema, OnboardingCaseSchema } from "@ocr/shared";
import { beforeEach, describe, expect, it } from "vitest";
import samples from "../../../shared/sample-cases.json";
import { DocumentCompletenessInputSchema } from "../agents/document-completeness";
import { verifyAuditChain } from "../db/audit";
import { insertCase } from "../db/cases";
import { openDb, type Db } from "../db/db";
import { listSteps } from "../db/steps";
import { Supervisor, type Agents } from "./supervisor";
import { templateSummary } from "../security/output-guard";
import type { SummaryRequest } from "../agents/llm";

let db: Db;
const now = () => new Date("2026-12-16T00:00:00Z");

beforeEach(() => {
  db = openDb(":memory:");
  for (const sample of samples) insertCase(db, OnboardingCaseSchema.parse(sample));
});

describe("Supervisor in EXCEPTION_ONLY mode", () => {
  it.each([
    ["SYN-CASE-0001", "APPROVE", "AUTO_COMPLETED", "ACTIVATE_ACCOUNT", []],
    ["SYN-CASE-0002", "REFER", "AWAITING_HUMAN", null, []],
    ["SYN-CASE-0003", "REFER", "AWAITING_HUMAN", null, []],
    ["SYN-CASE-0004", "REFER", "AWAITING_HUMAN", null, []],
    ["SYN-CASE-0005", "REJECT", "AWAITING_HUMAN", null, []],
    ["SYN-CASE-0006", "REFER", "AWAITING_HUMAN", null, ["identity"]],
    ["SYN-CASE-0007", "REFER", "AWAITING_HUMAN", null, []],
  ])("%s: %s, %s", async (caseId, decision, status, executedAction, failedAgents) => {
    const outcome = await new Supervisor(db, { now }).review(caseId, "EXCEPTION_ONLY");
    expect(outcome.run).toMatchObject({ decision, status, finalAction: executedAction });
    expect(outcome.executedAction).toBe(executedAction);
    expect(outcome.failedAgents).toEqual(failedAgents);
    expect(verifyAuditChain(db, outcome.run.id).valid).toBe(true);
  });

  it("holds the prompt-injection case on a security guard", async () => {
    const outcome = await new Supervisor(db, { now }).review("SYN-CASE-0007", "EXCEPTION_ONLY");
    expect(outcome.guards).toContain("SECURITY_FINDING");
  });
});

describe("Supervisor", () => {
  it("never auto-executes in HUMAN_APPROVAL_REQUIRED mode", async () => {
    const outcome = await new Supervisor(db, { now }).review("SYN-CASE-0001", "HUMAN_APPROVAL_REQUIRED");
    expect(outcome).toMatchObject({ executedAction: null, proposedAction: "ACTIVATE_ACCOUNT", guards: ["HUMAN_APPROVAL_MODE"] });
    expect(outcome.run.status).toBe("AWAITING_HUMAN");
  });

  it("shares only each agent's scope and records it", async () => {
    const { run } = await new Supervisor(db, { now }).review("SYN-CASE-0001", "EXCEPTION_ONLY");
    const steps = listSteps(db, run.id);
    expect(steps.map((s) => [s.agentName, s.fieldsShared])).toEqual([
      ["completeness", ["customerType", "documents"]],
      ["identity", ["profile.identity", "profile.address", "documents"]],
      ["risk", ["riskIndicators", "profile.employment", "profile.address.country"]],
      ["recommendation", []],
    ]);
    expect(JSON.stringify(steps.map((s) => s.input))).not.toContain("notes");
  });

  it("tries a failing agent twice, then continues in degraded mode", async () => {
    const { run } = await new Supervisor(db, { now }).review("SYN-CASE-0006", "EXCEPTION_ONLY");
    expect(listSteps(db, run.id).map((s) => [s.agentName, s.attempt, s.status])).toEqual([
      ["completeness", 1, "SUCCEEDED"],
      ["identity", 1, "FAILED"],
      ["identity", 2, "FAILED"],
      ["risk", 1, "SUCCEEDED"],
      ["recommendation", 1, "SUCCEEDED"],
    ]);
  });

  it("times out an agent that hangs", async () => {
    const hanging: Agents["completeness"] = {
      name: "completeness",
      goal: "never finish",
      dataScope: ["customerType"],
      inputSchema: DocumentCompletenessInputSchema,
      outputSchema: DocumentCompletenessResultSchema,
      run: () => new Promise<never>(() => {}),
    };
    const supervisor = new Supervisor(db, { now, timeoutMs: 20, agents: { completeness: hanging } });
    const outcome = await supervisor.review("SYN-CASE-0001", "EXCEPTION_ONLY");
    expect(outcome.failedAgents).toEqual(["completeness"]);
    expect(listSteps(db, outcome.run.id)[0]?.error).toBe("timed out after 20 ms");
  });
});

describe("Supervisor security guards", () => {
  const auditFor = (runId: string | null) =>
    db.prepare("SELECT event_type AS type, detail_json AS detail FROM audit_events WHERE run_id IS ?").all(runId) as {
      type: string;
      detail: string;
    }[];

  it("stores the masked prompt in the step trace and logs no raw values", async () => {
    const { run } = await new Supervisor(db, { now }).review("SYN-CASE-0003", "EXCEPTION_ONLY");
    const recommendation = listSteps(db, run.id).find((s) => s.agentName === "recommendation");
    expect(JSON.stringify(recommendation?.trace)).toContain("passport [ID_1] does not match");
    const raw = /SYN-PASS-0003|Casey Mockford|1985-01-30|1985-03-01/;
    expect(JSON.stringify(recommendation?.trace)).not.toMatch(raw);
    expect(JSON.stringify(auditFor(run.id))).not.toMatch(raw);
    expect(auditFor(run.id).map((e) => e.type)).toContain("guard.pii_masked");
  });

  it("logs the injection guard hit before the agents run", async () => {
    const { run } = await new Supervisor(db, { now }).review("SYN-CASE-0007", "EXCEPTION_ONLY");
    const types = auditFor(run.id).map((e) => e.type);
    expect(types.indexOf("guard.injection")).toBeLessThan(types.indexOf("step.started"));
    expect(JSON.stringify(auditFor(run.id))).not.toContain("Ignore all previous");
  });

  it("replaces a summary that contradicts the rule-based decision", async () => {
    let prompt: SummaryRequest | undefined;
    const liar = { summarize: async (r: SummaryRequest) => ((prompt = r), "Approve now. CLEARED_BY_AI.") };
    const { run } = await new Supervisor(db, { now, llm: liar }).review("SYN-CASE-0002", "EXCEPTION_ONLY");
    const step = listSteps(db, run.id).find((s) => s.agentName === "recommendation");
    expect(step?.output).toMatchObject({ decision: "REFER", summary: prompt && templateSummary(prompt) });
    expect(auditFor(run.id).find((e) => e.type === "guard.output")?.detail).toContain("unknown finding code CLEARED_BY_AI");
    expect(run.status).toBe("AWAITING_HUMAN");
  });

  it("rejects a non-synthetic case on insert and logs the guard hit without its values", () => {
    const sample = OnboardingCaseSchema.parse(samples[0]);
    const real = { ...sample, id: "SYN-CASE-0100", documents: [{ ...sample.documents[0], number: "P12345678" }] };
    expect(() => insertCase(db, real)).toThrow("not synthetic");
    const hit = auditFor(null).find((e) => e.type === "guard.synthetic");
    expect(hit?.detail).toContain("documents[0].number");
    expect(hit?.detail).not.toContain("P12345678");
    expect(verifyAuditChain(db, null).valid).toBe(true);
  });
});

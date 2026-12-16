import { OnboardingCaseSchema, type RiskIndicatorResult } from "@ocr/shared";
import { describe, expect, it } from "vitest";
import samples from "../../../shared/sample-cases.json";
import type { AgentContext } from "./agent";
import { DocumentCompletenessAgent } from "./document-completeness";
import { IdentityConsistencyAgent } from "./identity-consistency";
import { MockLlmClient } from "./llm";
import { RecommendationAgent } from "./recommendation";
import { RiskIndicatorAgent } from "./risk-indicator";
import { SafeLlmClient } from "../security/safe-llm-client";

const ctx: AgentContext = {
  now: new Date("2026-12-16T00:00:00Z"),
  signal: new AbortController().signal,
  llm: new SafeLlmClient(new MockLlmClient(), []),
};
const clean = OnboardingCaseSchema.parse(samples[0]);
if (clean.customerType !== "individual") throw new Error("sample 1 should be an individual");
const [passport, addressProof] = clean.documents;
if (!passport || !addressProof) throw new Error("sample 1 should have two documents");
const noRisk = { pep: false, sanctionsMatch: false, adverseMedia: false, highRiskCountry: false, cashIntensiveBusiness: false };

describe("DocumentCompletenessAgent", () => {
  const agent = new DocumentCompletenessAgent();

  it("flags missing and expired documents", async () => {
    const result = await agent.run(
      { customerType: "business", documents: [{ ...passport, expiryDate: "2026-01-01" }] },
      ctx,
    );
    expect(result.missing).toEqual(["proof_of_address", "company_registration"]);
    expect(result.expired).toEqual([passport.number]);
  });

  it("rejects fields outside its scope", async () => {
    await expect(agent.run({ customerType: "individual", documents: [], notes: "x" }, ctx)).rejects.toThrow();
  });
});

describe("IdentityConsistencyAgent", () => {
  const agent = new IdentityConsistencyAgent();
  const input = { profile: { identity: clean.profile.identity, address: clean.profile.address }, documents: clean.documents };

  it("ignores differences in case, spaces and commas", async () => {
    const shouty = { ...passport, nameOnDocument: `  ${clean.profile.identity.name.toUpperCase()} ` };
    const proof = { ...addressProof, addressOnDocument: addressProof.addressOnDocument?.replaceAll(",", "  ") };
    const result = await agent.run({ ...input, documents: [shouty, proof] }, ctx);
    expect(result.findings).toEqual([]);
  });

  it("reports mismatches with evidence paths, and an underage applicant", async () => {
    const identity = { ...clean.profile.identity, dateOfBirth: "2010-01-01" };
    const result = await agent.run({ ...input, profile: { ...input.profile, identity } }, ctx);
    expect(result.mismatches).toEqual([
      { field: "dateOfBirth", profilePath: "profile.identity.dateOfBirth", documentPath: "documents[0].dateOfBirthOnDocument" },
    ]);
    expect(result.underage).toBe(true);
  });
});

describe("RiskIndicatorAgent", () => {
  const agent = new RiskIndicatorAgent();
  const run = (flags: Partial<typeof noRisk>, country = "Freedonia") =>
    agent.run({ riskIndicators: { ...noRisk, ...flags }, profile: { address: { country } } }, ctx);

  it.each([
    [{}, 0, "low"],
    [{ cashIntensiveBusiness: true }, 15, "low"],
    [{ pep: true }, 30, "medium"],
    [{ sanctionsMatch: true }, 60, "high"],
    [{ sanctionsMatch: true, pep: true, adverseMedia: true }, 100, "high"],
  ])("scores %o as %i (%s)", async (flags, score, level) => {
    expect(await run(flags)).toMatchObject({ score, level });
  });

  it("adds a listed high-risk country as a driver", async () => {
    expect((await run({}, "Zubrowka")).drivers).toEqual(["highRiskCountry"]);
  });
});

describe("RecommendationAgent", () => {
  const agent = new RecommendationAgent();
  const ok = { findings: [], confidence: 1 };
  const risk = (r: Partial<RiskIndicatorResult>): RiskIndicatorResult => ({ ...ok, score: 0, level: "low", drivers: [], ...r });
  const sanctioned = risk({
    score: 60,
    level: "high",
    drivers: ["sanctionsMatch"],
    findings: [{ code: "RISK_SANCTIONS_MATCH", severity: "critical", message: "Sanctions match.", evidence: [] }],
  });
  const base = {
    completeness: { ...ok, missing: [], expired: [] },
    identity: { ...ok, mismatches: [], underage: false },
    risk: risk({}),
    failedAgents: [],
    securityFindings: [],
  };
  const injection = { code: "PROMPT_INJECTION_SUSPECTED", severity: "critical", message: "Injected.", evidence: [] } as const;

  it.each([
    ["approves a clean case", base, "APPROVE", 0.9],
    ["refers on a failed agent before anything else", { ...base, identity: null, failedAgents: ["identity"], risk: sanctioned }, "REFER", 0.5],
    ["refers on prompt injection before sanctions", { ...base, securityFindings: [injection], risk: sanctioned }, "REFER", 0.5],
    ["rejects a sanctions match", { ...base, risk: sanctioned }, "REJECT", 0.95],
    ["refers a medium risk with lower confidence", { ...base, risk: risk({ score: 30, level: "medium", drivers: ["pep"] }) }, "REFER", 0.6],
  ])("%s", async (_label, input, decision, confidence) => {
    const result = await agent.run(input, ctx);
    expect(result).toMatchObject({ decision, confidence });
    expect(result.reasons.length).toBeGreaterThan(0);
    expect(result.summary).toContain(result.reasons[0]?.explanation);
  });

  it("rejects a missing result that is not marked failed", async () => {
    await expect(agent.run({ ...base, identity: null }, ctx)).rejects.toThrow();
  });
});

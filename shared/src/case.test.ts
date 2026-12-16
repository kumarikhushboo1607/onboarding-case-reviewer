import { describe, expect, it } from "vitest";
import samples from "../sample-cases.json";
import { OnboardingCaseSchema } from "./case";

const valid = OnboardingCaseSchema.parse(samples[0]);

describe("OnboardingCaseSchema", () => {
  it.each([
    ["an unknown field", { ...valid, extra: true }],
    ["an unknown nested field", { ...valid, riskIndicators: { ...valid.riskIndicators, x: 1 } }],
    ["an over-long string", { ...valid, notes: "a".repeat(2001) }],
    ["non-synthetic data", { ...valid, synthetic: false }],
  ])("rejects %s", (_label, input) => {
    expect(OnboardingCaseSchema.safeParse(input).success).toBe(false);
  });
});

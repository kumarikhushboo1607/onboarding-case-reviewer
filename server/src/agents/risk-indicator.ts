import {
  AddressSchema,
  CompanySchema,
  EmploymentSchema,
  RiskIndicatorResultSchema,
  RiskIndicatorsSchema,
  type Finding,
  type RiskIndicatorResult,
  type RiskIndicators,
  type RiskLevel,
} from "@ocr/shared";
import { z } from "zod";
import { BaseAgent, normalise } from "./agent";

export const RiskIndicatorInputSchema = z
  .object({
    riskIndicators: RiskIndicatorsSchema,
    profile: z
      .object({
        employment: EmploymentSchema.optional(),
        company: CompanySchema.optional(),
        address: AddressSchema.pick({ country: true }).strict(),
      })
      .strict(),
  })
  .strict();
type Input = z.infer<typeof RiskIndicatorInputSchema>;

type Indicator = keyof RiskIndicators;

const RULES: Record<Indicator, { weight: number; code: string; message: string }> = {
  sanctionsMatch: { weight: 60, code: "RISK_SANCTIONS_MATCH", message: "The applicant matches a sanctions list." },
  pep: { weight: 30, code: "RISK_PEP", message: "The applicant is a politically exposed person." },
  adverseMedia: { weight: 25, code: "RISK_ADVERSE_MEDIA", message: "Adverse media was found about the applicant." },
  highRiskCountry: { weight: 25, code: "RISK_HIGH_RISK_COUNTRY", message: "The applicant is linked to a high-risk country." },
  cashIntensiveBusiness: { weight: 15, code: "RISK_CASH_INTENSIVE", message: "The business is cash-intensive." },
};

/** Fictional countries, matching the synthetic data. */
const HIGH_RISK_COUNTRIES = new Set(["zubrowka"]);

function levelFor(score: number): RiskLevel {
  if (score >= 60) return "high";
  if (score >= 25) return "medium";
  return "low";
}

export class RiskIndicatorAgent extends BaseAgent<Input, RiskIndicatorResult> {
  readonly name = "risk";
  readonly goal = "Score the case's financial-crime risk from its risk indicators.";
  readonly dataScope = ["riskIndicators", "profile.employment", "profile.company", "profile.address.country"];
  readonly inputSchema = RiskIndicatorInputSchema;
  readonly outputSchema = RiskIndicatorResultSchema;

  protected evaluate({ riskIndicators, profile }: Input): RiskIndicatorResult {
    const findings: Finding[] = [];
    const flags = { ...riskIndicators };

    if (HIGH_RISK_COUNTRIES.has(normalise(profile.address.country)) && !flags.highRiskCountry) {
      flags.highRiskCountry = true;
      findings.push({
        code: "RISK_COUNTRY_LISTED",
        severity: "warning",
        message: "The address country is on the high-risk list, but the indicator was not set.",
        evidence: [{ path: "profile.address.country", value: profile.address.country }],
      });
    }

    const drivers = RiskIndicatorsSchema.keyof().options.filter((indicator) => flags[indicator]);
    for (const indicator of drivers) {
      findings.push({
        code: RULES[indicator].code,
        severity: indicator === "sanctionsMatch" ? "critical" : "warning",
        message: RULES[indicator].message,
        evidence: [{ path: `riskIndicators.${indicator}`, value: riskIndicators[indicator] }],
      });
    }

    const score = Math.min(100, drivers.reduce((sum, indicator) => sum + RULES[indicator].weight, 0));
    return { findings, confidence: 1, score, level: levelFor(score), drivers };
  }
}

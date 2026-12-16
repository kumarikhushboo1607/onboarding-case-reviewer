import { z } from "zod";
import { SyntheticIdSchema, isoDate, longText, shortText } from "./common";

export const IdentitySchema = z
  .object({
    name: shortText,
    dateOfBirth: isoDate,
    nationality: shortText,
    idDocumentNumber: SyntheticIdSchema,
  })
  .strict();

export const AddressSchema = z
  .object({
    line1: shortText,
    city: shortText,
    postcode: shortText,
    country: shortText,
  })
  .strict();

export const EmploymentSchema = z
  .object({
    employer: shortText,
    occupation: shortText,
    description: longText,
  })
  .strict();

export const CompanySchema = z
  .object({
    name: shortText,
    registrationNumber: SyntheticIdSchema,
    description: longText,
  })
  .strict();

export const DocumentSchema = z
  .object({
    type: z.enum(["passport", "national_id", "proof_of_address", "company_registration"]),
    number: SyntheticIdSchema,
    issueDate: isoDate,
    expiryDate: isoDate.optional(),
    nameOnDocument: shortText,
    dateOfBirthOnDocument: isoDate.optional(),
    addressOnDocument: shortText.optional(),
    remarks: longText.optional(),
  })
  .strict();
export type CaseDocument = z.infer<typeof DocumentSchema>;

export const RiskIndicatorsSchema = z
  .object({
    pep: z.boolean(),
    sanctionsMatch: z.boolean(),
    adverseMedia: z.boolean(),
    highRiskCountry: z.boolean(),
    cashIntensiveBusiness: z.boolean(),
  })
  .strict();
export type RiskIndicators = z.infer<typeof RiskIndicatorsSchema>;

export const AgentNameSchema = z.enum(["completeness", "identity", "risk", "recommendation"]);
export type AgentName = z.infer<typeof AgentNameSchema>;

const caseFields = {
  id: SyntheticIdSchema,
  reference: shortText,
  synthetic: z.literal(true),
  documents: z.array(DocumentSchema).max(20),
  riskIndicators: RiskIndicatorsSchema,
  notes: longText,
  simulateFailure: AgentNameSchema.optional(),
};

export const OnboardingCaseSchema = z.discriminatedUnion("customerType", [
  z
    .object({
      ...caseFields,
      customerType: z.literal("individual"),
      profile: z
        .object({ identity: IdentitySchema, address: AddressSchema, employment: EmploymentSchema })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...caseFields,
      customerType: z.literal("business"),
      // For a business, identity is the director's.
      profile: z
        .object({ identity: IdentitySchema, address: AddressSchema, company: CompanySchema })
        .strict(),
    })
    .strict(),
]);
export type OnboardingCase = z.infer<typeof OnboardingCaseSchema>;

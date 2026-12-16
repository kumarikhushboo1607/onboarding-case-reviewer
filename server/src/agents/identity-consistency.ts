import {
  AddressSchema,
  DocumentSchema,
  IdentityConsistencyResultSchema,
  IdentitySchema,
  type CaseDocument,
  type Finding,
  type IdentityConsistencyResult,
  type IdentityField,
} from "@ocr/shared";
import { z } from "zod";
import { BaseAgent, isoDay, normalise, type AgentContext } from "./agent";

export const IdentityConsistencyInputSchema = z
  .object({
    profile: z.object({ identity: IdentitySchema, address: AddressSchema }).strict(),
    documents: z.array(DocumentSchema).max(20),
  })
  .strict();
type Input = z.infer<typeof IdentityConsistencyInputSchema>;

const ID_DOCUMENT_TYPES: CaseDocument["type"][] = ["passport", "national_id"];

const CHECKS: Record<IdentityField, { code: string; label: string; severity: Finding["severity"] }> = {
  name: { code: "NAME_MISMATCH", label: "Name", severity: "critical" },
  dateOfBirth: { code: "DOB_MISMATCH", label: "Date of birth", severity: "critical" },
  address: { code: "ADDRESS_MISMATCH", label: "Address", severity: "warning" },
};

function ageOn(dateOfBirth: string, today: string): number {
  const years = Number(today.slice(0, 4)) - Number(dateOfBirth.slice(0, 4));
  return today.slice(5) < dateOfBirth.slice(5) ? years - 1 : years;
}

export class IdentityConsistencyAgent extends BaseAgent<Input, IdentityConsistencyResult> {
  readonly name = "identity";
  readonly goal = "Check that the profile's name, date of birth and address match the documents.";
  readonly dataScope = ["profile.identity", "profile.address", "documents"];
  readonly inputSchema = IdentityConsistencyInputSchema;
  readonly outputSchema = IdentityConsistencyResultSchema;

  protected evaluate({ profile, documents }: Input, ctx: AgentContext): IdentityConsistencyResult {
    const { identity, address } = profile;
    const findings: Finding[] = [];
    const mismatches: IdentityConsistencyResult["mismatches"] = [];

    const compare = (
      field: IdentityField,
      profile: { path: string; value: string },
      doc: CaseDocument,
      document: { path: string; value: string | undefined },
    ) => {
      if (document.value === undefined || normalise(document.value) === normalise(profile.value)) return;
      const check = CHECKS[field];
      mismatches.push({ field, profilePath: profile.path, documentPath: document.path });
      findings.push({
        code: check.code,
        severity: check.severity,
        message: `${check.label} on ${doc.type.replaceAll("_", " ")} ${doc.number} does not match the profile.`,
        evidence: [profile, { path: document.path, value: document.value }],
      });
    };

    const fullAddress = [address.line1, address.city, address.postcode, address.country].join(", ");
    documents.forEach((doc, index) => {
      const at = `documents[${index}]`;
      // A company registration carries the company's name, not the person's.
      if (doc.type !== "company_registration") {
        compare("name", { path: "profile.identity.name", value: identity.name }, doc, {
          path: `${at}.nameOnDocument`,
          value: doc.nameOnDocument,
        });
      }
      compare("dateOfBirth", { path: "profile.identity.dateOfBirth", value: identity.dateOfBirth }, doc, {
        path: `${at}.dateOfBirthOnDocument`,
        value: doc.dateOfBirthOnDocument,
      });
      compare("address", { path: "profile.address", value: fullAddress }, doc, {
        path: `${at}.addressOnDocument`,
        value: doc.addressOnDocument,
      });
    });

    const underage = ageOn(identity.dateOfBirth, isoDay(ctx.now)) < 18;
    if (underage) {
      findings.push({
        code: "UNDERAGE",
        severity: "critical",
        message: "The applicant is under 18 according to the profile's date of birth.",
        evidence: [{ path: "profile.identity.dateOfBirth", value: identity.dateOfBirth }],
      });
    }

    const hasIdDocument = documents.some((doc) => ID_DOCUMENT_TYPES.includes(doc.type));
    if (!hasIdDocument) {
      findings.push({
        code: "ID_DOCUMENT_UNAVAILABLE",
        severity: "warning",
        message: "There is no ID document to compare against the profile.",
        evidence: [{ path: "documents", value: null }],
      });
    }

    return { findings, confidence: hasIdDocument ? 1 : 0.5, mismatches, underage };
  }
}

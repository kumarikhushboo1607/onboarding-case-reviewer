import {
  DocumentCompletenessResultSchema,
  DocumentSchema,
  type CaseDocument,
  type DocumentCompletenessResult,
  type Finding,
  type OnboardingCase,
  type RequiredDocument,
} from "@ocr/shared";
import { z } from "zod";
import { BaseAgent, isoDay, type AgentContext } from "./agent";

export const DocumentCompletenessInputSchema = z
  .object({
    customerType: z.enum(["individual", "business"]),
    documents: z.array(DocumentSchema).max(20),
  })
  .strict();
type Input = z.infer<typeof DocumentCompletenessInputSchema>;

const REQUIRED: Record<OnboardingCase["customerType"], RequiredDocument[]> = {
  individual: ["identity_document", "proof_of_address"],
  business: ["identity_document", "proof_of_address", "company_registration"],
};

const SATISFIED_BY: Record<RequiredDocument, CaseDocument["type"][]> = {
  identity_document: ["passport", "national_id"],
  proof_of_address: ["proof_of_address"],
  company_registration: ["company_registration"],
};

export class DocumentCompletenessAgent extends BaseAgent<Input, DocumentCompletenessResult> {
  readonly name = "completeness";
  readonly goal = "Check that every required document is present and in date.";
  readonly dataScope = ["customerType", "documents"];
  readonly inputSchema = DocumentCompletenessInputSchema;
  readonly outputSchema = DocumentCompletenessResultSchema;

  protected evaluate({ customerType, documents }: Input, ctx: AgentContext): DocumentCompletenessResult {
    const today = isoDay(ctx.now);
    const findings: Finding[] = [];

    const missing = REQUIRED[customerType].filter(
      (kind) => !documents.some((doc) => SATISFIED_BY[kind].includes(doc.type)),
    );
    for (const kind of missing) {
      findings.push({
        code: "DOC_MISSING",
        severity: "critical",
        message: `Required document missing: ${kind.replaceAll("_", " ")}.`,
        evidence: [{ path: "documents", value: documents.map((doc) => doc.type).join(", ") }],
      });
    }

    const expired: string[] = [];
    documents.forEach((doc, index) => {
      if (doc.expiryDate === undefined || doc.expiryDate >= today) return;
      expired.push(doc.number);
      findings.push({
        code: "DOC_EXPIRED",
        severity: "critical",
        message: `${doc.type.replaceAll("_", " ")} ${doc.number} expired on ${doc.expiryDate}.`,
        evidence: [{ path: `documents[${index}].expiryDate`, value: doc.expiryDate }],
      });
    });

    return { findings, confidence: 1, missing, expired };
  }
}

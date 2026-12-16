import { OnboardingCaseSchema, SyntheticIdSchema, type OnboardingCase } from "@ocr/shared";
import { z } from "zod";
import { appendAuditEvent } from "./audit";
import type { Db } from "./db";

function parsePayload(payload: unknown): OnboardingCase {
  return OnboardingCaseSchema.parse(JSON.parse(z.string().parse(payload)));
}

/** Returns false, and changes nothing, if a case with this ID already exists. */
export function insertCase(db: Db, input: OnboardingCase): boolean {
  const onboardingCase = OnboardingCaseSchema.parse(input);
  return db
    .transaction(() => {
      const { changes } = db
        .prepare(
          `INSERT INTO cases (id, reference, customer_type, payload_json, created_at)
           VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        )
        .run(
          onboardingCase.id,
          onboardingCase.reference,
          onboardingCase.customerType,
          JSON.stringify(onboardingCase),
          new Date().toISOString(),
        );
      if (changes === 0) return false;
      appendAuditEvent(db, {
        runId: null,
        actor: "system",
        eventType: "case.created",
        detail: { caseId: onboardingCase.id },
      });
      return true;
    })
    .immediate();
}

export function getCase(db: Db, id: string): OnboardingCase | undefined {
  const payload = db
    .prepare("SELECT payload_json FROM cases WHERE id = ?")
    .pluck()
    .get(SyntheticIdSchema.parse(id));
  return payload === undefined ? undefined : parsePayload(payload);
}

export function listCases(db: Db): OnboardingCase[] {
  return db.prepare("SELECT payload_json FROM cases ORDER BY id").pluck().all().map(parsePayload);
}

import { OnboardingCaseSchema, SyntheticIdSchema, type OnboardingCase } from "@ocr/shared";
import { z } from "zod";
import { appendAuditEvent } from "./audit";
import { syntheticGuard, type SyntheticViolation } from "../security/synthetic-guard";
import type { Db } from "./db";

function parsePayload(payload: unknown): OnboardingCase {
  return OnboardingCaseSchema.parse(JSON.parse(z.string().parse(payload)));
}

export class SyntheticGuardError extends Error {
  constructor(readonly violations: SyntheticViolation[]) {
    super(`case rejected as not synthetic: ${violations.map((v) => v.path).join(", ")}`);
  }
}

/**
 * Returns false, and changes nothing, if a case with this ID already exists. Throws on a
 * non-synthetic case, after logging the guard hit outside any transaction so it is kept.
 */
export function insertCase(db: Db, input: unknown): boolean {
  const guard = syntheticGuard(input);
  if (!guard.ok) {
    // Paths come from the caller's keys, so bound them to keep the audit event a sane size.
    const violations = guard.violations.slice(0, 20).map((v) => ({ ...v, path: v.path.slice(0, 200) }));
    appendAuditEvent(db, { runId: null, actor: "system", eventType: "guard.synthetic", detail: { violations } });
    throw new SyntheticGuardError(violations);
  }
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

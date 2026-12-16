import {
  ApiErrorSchema,
  ChainVerificationSchema,
  OnboardingCaseSchema,
  RunDetailSchema,
  RunSchema,
  type AutonomyMode,
  type HumanDecisionRequest,
} from "@ocr/shared";
import { z } from "zod";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly issues: { path: string; message: string }[] = [],
  ) {
    super(message);
  }
}

/** Every response is validated against a shared schema before the page uses it. */
async function request<T>(path: string, schema: z.ZodType<T>, body?: string): Promise<T> {
  const response = await fetch(
    path,
    body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body },
  );
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = ApiErrorSchema.safeParse(json);
    throw parsed.success
      ? new ApiError(parsed.data.error, parsed.data.issues)
      : new ApiError(`Request failed (${response.status}). Is the server running?`);
  }
  return schema.parse(json);
}

const CasesSchema = z.object({ cases: z.array(OnboardingCaseSchema) });
const CaseResponseSchema = z.object({ case: OnboardingCaseSchema });
const RunResponseSchema = z.object({ run: RunSchema });

const run = (runId: string) => `/api/runs/${encodeURIComponent(runId)}`;

export const api = {
  listCases: async () => (await request("/api/cases", CasesSchema)).cases,
  /** Sends the pasted text unchanged, so the server does all the validation. */
  createCase: async (json: string) => (await request("/api/cases", CaseResponseSchema, json)).case,
  startRun: async (caseId: string, mode: AutonomyMode) =>
    (await request(`/api/cases/${encodeURIComponent(caseId)}/runs`, RunResponseSchema, JSON.stringify({ mode }))).run,
  getRun: (runId: string) => request(run(runId), RunDetailSchema),
  verifyAudit: (runId: string) => request(`${run(runId)}/audit/verify`, ChainVerificationSchema),
  decide: (runId: string, decision: HumanDecisionRequest) =>
    request(`${run(runId)}/decision`, RunResponseSchema, JSON.stringify(decision)),
};

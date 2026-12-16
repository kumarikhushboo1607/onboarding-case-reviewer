import { CreateRunRequestSchema, OnboardingCaseSchema, SyntheticIdSchema, type OnboardingCase } from "@ocr/shared";
import { Router } from "express";
import { z } from "zod";
import { getCase, insertCase, listCases, SyntheticGuardError } from "../db/cases";
import type { Db } from "../db/db";
import { parseRequest, RequestError } from "../http/errors";
import type { Supervisor } from "../orchestrator/supervisor";
import { syntheticGuard } from "../security/synthetic-guard";

const JsonObjectSchema = z.record(z.string(), z.unknown());
const SqliteUniqueSchema = z.object({ code: z.literal("SQLITE_CONSTRAINT_UNIQUE") });

export function casesRouter(db: Db, supervisor: Supervisor): Router {
  const router = Router();

  const findCase = (rawId: string): OnboardingCase => {
    const found = getCase(db, parseRequest(SyntheticIdSchema, rawId));
    if (!found) throw new RequestError(404, "Case not found");
    return found;
  };

  router.get("/", (_req, res) => {
    res.json({ cases: listCases(db) });
  });

  router.get("/:id", (req, res) => {
    res.json({ case: findCase(req.params.id) });
  });

  router.post("/", (req, res) => {
    const body = parseRequest(JsonObjectSchema, req.body);
    // A non-synthetic body skips this, so insertCase runs the guard and logs the hit.
    if (syntheticGuard(body).ok) parseRequest(OnboardingCaseSchema, body);
    try {
      if (!insertCase(db, body)) throw new RequestError(409, "A case with this ID already exists");
    } catch (error) {
      if (error instanceof SyntheticGuardError) {
        const issues = error.violations.map((v) => ({ path: v.path, message: v.reason }));
        throw new RequestError(400, "Case rejected: only synthetic data is accepted", issues);
      }
      if (SqliteUniqueSchema.safeParse(error).success) {
        throw new RequestError(409, "A case with this reference already exists");
      }
      throw error;
    }
    res.status(201).json({ case: OnboardingCaseSchema.parse(body) });
  });

  router.post("/:id/runs", async (req, res) => {
    const { id } = findCase(req.params.id);
    const { mode } = parseRequest(CreateRunRequestSchema, req.body);
    res.status(201).json(await supervisor.review(id, mode));
  });

  return router;
}

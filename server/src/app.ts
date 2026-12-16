import { HealthSchema } from "@ocr/shared";
import cors from "cors";
import express, { type Express } from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import type { Db } from "./db/db";
import { errorHandler, RequestError } from "./http/errors";
import { Supervisor } from "./orchestrator/supervisor";
import { casesRouter } from "./routes/cases";
import { runsRouter } from "./routes/runs";

const WEB_ORIGIN = "http://localhost:5173";

export function createApp(db: Db, supervisor: Supervisor = new Supervisor(db)): Express {
  const app = express();
  app.use(helmet());
  app.use(cors({ origin: [WEB_ORIGIN] }));
  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: 60,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: { error: "Too many requests" },
    }),
  );
  app.use(express.json({ limit: "100kb" }));

  app.get("/api/health", (_req, res) => {
    res.json(HealthSchema.parse({ status: "ok" }));
  });
  app.use("/api/cases", casesRouter(db, supervisor));
  app.use("/api/runs", runsRouter(db));

  app.use(() => {
    throw new RequestError(404, "Not found");
  });
  app.use(errorHandler);
  return app;
}

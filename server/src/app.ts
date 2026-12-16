import express, { type Express } from "express";
import { HealthSchema } from "@ocr/shared";

export function createApp(): Express {
  const app = express();
  app.use(express.json());

  app.get("/api/health", (_req, res) => {
    res.json(HealthSchema.parse({ status: "ok" }));
  });

  return app;
}

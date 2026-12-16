import type { ErrorRequestHandler } from "express";
import { z } from "zod";

export type Issue = { path: string; message: string };

/** An error whose message is safe to send to the client. */
export class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly issues?: Issue[],
  ) {
    super(message);
  }
}

/**
 * Validates request data. Only these failures become a 400: a ZodError thrown anywhere
 * else is a server fault and stays a generic 500.
 */
export function parseRequest<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const issues = result.error.issues.slice(0, 20).map((issue) => ({
    path: issue.path.join(".").slice(0, 200),
    message: issue.message.slice(0, 500),
  }));
  throw new RequestError(400, "Invalid request", issues);
}

/** body-parser errors carry a status and a type. */
const BodyErrorSchema = z.object({ status: z.number().int().min(400).max(499), type: z.string() });

const BODY_MESSAGES: Record<string, string> = {
  "entity.parse.failed": "Request body is not valid JSON",
  "entity.too.large": "Request body is too large",
};

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (error instanceof RequestError) {
    res.status(error.status).json({ error: error.message, ...(error.issues && { issues: error.issues }) });
    return;
  }
  const body = BodyErrorSchema.safeParse(error);
  if (body.success) {
    res.status(body.data.status).json({ error: BODY_MESSAGES[body.data.type] ?? "Invalid request" });
    return;
  }
  console.error(error);
  res.status(500).json({ error: "Internal server error" });
};

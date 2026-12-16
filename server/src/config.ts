import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const root = fileURLToPath(new URL("../../", import.meta.url));

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_PATH: z.string().min(1).max(500).default("server/data.db"),
});

/** Reads .env at the repository root. Variables already set in the environment win. */
export function loadConfig(): { port: number; databasePath: string } {
  try {
    process.loadEnvFile(resolve(root, ".env"));
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
  }
  const env = EnvSchema.parse(process.env);
  const databasePath = env.DATABASE_PATH === ":memory:" ? env.DATABASE_PATH : resolve(root, env.DATABASE_PATH);
  if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
  return { port: env.PORT, databasePath };
}

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { OnboardingCaseSchema } from "@ocr/shared";
import { z } from "zod";
import { insertCase } from "./db/cases";
import { openDb } from "./db/db";

const file = new URL("../../shared/sample-cases.json", import.meta.url);
// Validates every case before anything is written.
const cases = z.array(OnboardingCaseSchema).parse(JSON.parse(readFileSync(file, "utf8")));

const db = openDb(fileURLToPath(new URL("../data.db", import.meta.url)));
const inserted = db.transaction(() => cases.filter((c) => insertCase(db, c)).length).immediate();
console.log(`seeded ${inserted} case(s), ${cases.length - inserted} already present`);
db.close();

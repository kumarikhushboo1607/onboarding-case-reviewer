import { readFileSync } from "node:fs";
import { z } from "zod";
import { OnboardingCaseSchema } from "../src/index";

const file = new URL("../sample-cases.json", import.meta.url);
const samples = z.array(z.unknown()).length(7).parse(JSON.parse(readFileSync(file, "utf8")));

let failures = 0;
samples.forEach((sample, index) => {
  const result = OnboardingCaseSchema.safeParse(sample);
  if (result.success) {
    console.log(`ok   ${result.data.reference} (${result.data.id})`);
  } else {
    failures += 1;
    console.error(`FAIL sample ${index + 1}\n${z.prettifyError(result.error)}`);
  }
});

if (failures > 0) throw new Error(`${failures} invalid sample case(s)`);

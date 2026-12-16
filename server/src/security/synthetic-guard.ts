const SYNTHETIC_ID = /^SYN-[A-Z]+-\d{4}$/;
/** Keys that hold an ID or document number: id, number, *Id, *Number. */
const ID_KEY = /^(?:id|number)$|(?:Id|Number)$/;

export type SyntheticViolation = { path: string; reason: "NOT_SYNTHETIC" | "MISSING_ID" | "INVALID_ID" | "TOO_DEEP" };
export type SyntheticGuardResult = { ok: true } | { ok: false; violations: SyntheticViolation[] };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A real case nests about four levels. The cap stops hostile input overflowing the stack. */
const MAX_DEPTH = 20;

function collect(value: unknown, path: string, out: SyntheticViolation[], depth = 0): void {
  if (depth > MAX_DEPTH) {
    out.push({ path, reason: "TOO_DEEP" });
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => collect(item, `${path}[${index}]`, out, depth + 1));
    return;
  }
  if (!isRecord(value)) return;
  for (const [key, child] of Object.entries(value)) {
    const childPath = path ? `${path}.${key}` : key;
    if (!ID_KEY.test(key)) collect(child, childPath, out, depth + 1);
    else if (typeof child !== "string" || !SYNTHETIC_ID.test(child)) out.push({ path: childPath, reason: "INVALID_ID" });
  }
}

/**
 * Rejects anything that is not explicitly synthetic or carries a non-synthetic ID.
 * Takes unknown so it runs before schema validation. Violations name paths, never values.
 */
export function syntheticGuard(input: unknown): SyntheticGuardResult {
  const violations: SyntheticViolation[] = [];
  if (!isRecord(input) || input.synthetic !== true) violations.push({ path: "synthetic", reason: "NOT_SYNTHETIC" });
  if (!isRecord(input) || !("id" in input)) violations.push({ path: "id", reason: "MISSING_ID" });
  collect(input, "", violations);
  return violations.length === 0 ? { ok: true } : { ok: false, violations };
}

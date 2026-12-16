const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Copies only the given dot paths out of source. Paths that do not exist (such as
 * profile.company on an individual) are skipped and left out of `shared`.
 */
export function pickFields(
  source: Record<string, unknown>,
  paths: readonly string[],
): { value: Record<string, unknown>; shared: string[] } {
  const value: Record<string, unknown> = {};
  const shared: string[] = [];
  for (const path of paths) {
    const parents = path.split(".");
    const leaf = parents.pop();
    if (leaf === undefined) continue;

    let from: unknown = source;
    for (const key of [...parents, leaf]) from = isRecord(from) ? from[key] : undefined;
    if (from === undefined) continue;

    let to = value;
    for (const key of parents) {
      const existing = to[key];
      const next = isRecord(existing) ? existing : {};
      to[key] = next;
      to = next;
    }
    to[leaf] = structuredClone(from);
    shared.push(path);
  }
  return { value, shared };
}

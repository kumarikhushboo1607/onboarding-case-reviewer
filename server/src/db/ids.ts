import type { Db } from "./db";

/** SYN-RUN-0001 … SYN-RUN-9999, then SYN-RUNA-0000, so the four-digit format never overflows. */
export function formatId(prefix: string, sequence: number): string {
  let letters = "";
  for (let block = Math.floor(sequence / 10000); block > 0; block = Math.floor((block - 1) / 26)) {
    letters = String.fromCharCode(65 + ((block - 1) % 26)) + letters;
  }
  return `SYN-${prefix}${letters}-${String(sequence % 10000).padStart(4, "0")}`;
}

/** Call inside the inserting transaction. Rows in these tables are never deleted. */
export function nextId(db: Db, table: "runs" | "agent_steps", prefix: string): string {
  const next = db.prepare(`SELECT COALESCE(MAX(rowid), 0) + 1 FROM ${table}`).pluck().get();
  return formatId(prefix, Number(next));
}

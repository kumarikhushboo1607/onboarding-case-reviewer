import Database from "better-sqlite3";
import { CaseSchema, type Case } from "@ocr/shared";

export type Db = Database.Database;

export function openDb(path: string): Db {
  const db = new Database(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS cases (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit_log (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      event TEXT NOT NULL,
      subject_id TEXT NOT NULL
    );
  `);
  return db;
}

/** Inserts a case and its audit entry atomically. Existing IDs are left untouched. */
export function insertCase(db: Db, input: Case): void {
  const { id, status } = CaseSchema.parse(input);
  db.transaction(() => {
    const { changes } = db
      .prepare("INSERT OR IGNORE INTO cases (id, status) VALUES (?, ?)")
      .run(id, status);
    if (changes > 0) {
      db.prepare("INSERT INTO audit_log (event, subject_id) VALUES (?, ?)").run("case.created", id);
    }
  })();
}

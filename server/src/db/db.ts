import { readFileSync } from "node:fs";
import Database from "better-sqlite3";

export type Db = Database.Database;

export function openDb(path: string): Db {
  const db = new Database(path);
  db.pragma("foreign_keys = ON");
  // Makes INSERT OR REPLACE fire the delete trigger too.
  db.pragma("recursive_triggers = ON");
  db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
  return db;
}

import { describe, expect, it } from "vitest";
import { insertCase, openDb } from "./db";

describe("insertCase", () => {
  it("audits a new case once", () => {
    const db = openDb(":memory:");
    insertCase(db, { id: "SYN-CAS-0001", status: "new" });
    insertCase(db, { id: "SYN-CAS-0001", status: "new" });
    expect(db.prepare("SELECT event, subject_id FROM audit_log").all()).toEqual([
      { event: "case.created", subject_id: "SYN-CAS-0001" },
    ]);
  });

  it("rejects a non-synthetic ID", () => {
    const db = openDb(":memory:");
    expect(() => insertCase(db, { id: "REAL-1", status: "new" })).toThrow();
  });
});

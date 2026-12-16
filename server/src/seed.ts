import { fileURLToPath } from "node:url";
import { insertCase, openDb } from "./db";

const db = openDb(fileURLToPath(new URL("../data.db", import.meta.url)));

for (const id of ["SYN-CAS-0001", "SYN-CAS-0002", "SYN-CAS-0003"]) {
  insertCase(db, { id, status: "new" });
}

console.log("seeded synthetic cases");
db.close();

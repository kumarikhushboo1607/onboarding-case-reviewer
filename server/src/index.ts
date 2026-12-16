import { createApp } from "./app";
import { loadConfig } from "./config";
import { openDb } from "./db/db";

const { port, databasePath } = loadConfig();

// Loopback only: the API has no authentication.
createApp(openDb(databasePath)).listen(port, "127.0.0.1", (error) => {
  if (error) throw error;
  console.log(`server listening on http://localhost:${port}`);
});

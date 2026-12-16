CREATE TABLE IF NOT EXISTS cases (
  id            TEXT PRIMARY KEY,
  reference     TEXT NOT NULL UNIQUE,
  customer_type TEXT NOT NULL,
  payload_json  TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS runs (
  id            TEXT PRIMARY KEY,
  case_id       TEXT NOT NULL REFERENCES cases (id),
  autonomy_mode TEXT NOT NULL,
  status        TEXT NOT NULL,
  decision      TEXT,
  confidence    REAL,
  final_action  TEXT,
  created_at    TEXT NOT NULL,
  completed_at  TEXT
);

CREATE TABLE IF NOT EXISTS agent_steps (
  id            TEXT PRIMARY KEY,
  run_id        TEXT NOT NULL REFERENCES runs (id),
  agent_name    TEXT NOT NULL,
  attempt       INTEGER NOT NULL,
  status        TEXT NOT NULL,
  fields_shared TEXT NOT NULL,
  input_json    TEXT NOT NULL,
  output_json   TEXT,
  error         TEXT,
  trace_json    TEXT,
  started_at    TEXT NOT NULL,
  finished_at   TEXT,
  UNIQUE (run_id, agent_name, attempt)
);

-- run_id is NULL for events outside any run (for example case creation).
CREATE TABLE IF NOT EXISTS audit_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id      TEXT REFERENCES runs (id),
  ts          TEXT NOT NULL,
  actor       TEXT NOT NULL,
  event_type  TEXT NOT NULL,
  detail_json TEXT NOT NULL,
  prev_hash   TEXT NOT NULL,
  hash        TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS audit_events_no_update BEFORE UPDATE ON audit_events
BEGIN SELECT RAISE(ABORT, 'audit_events is append-only'); END;

CREATE TRIGGER IF NOT EXISTS audit_events_no_delete BEFORE DELETE ON audit_events
BEGIN SELECT RAISE(ABORT, 'audit_events is append-only'); END;

import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import samples from "../../shared/sample-cases.json";
import { createApp } from "./app";
import { openDb, type Db } from "./db/db";

let db: Db;
let server: Server;
let base: string;

beforeEach(async () => {
  db = openDb(":memory:");
  server = createApp(db).listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => {
  server.close();
  vi.restoreAllMocks();
});

/** The fields these tests read. Each response has only some of them. */
type Body = {
  run: { id: string; status: string; finalAction: string | null; decision: string | null };
  case: unknown;
  cases: unknown[];
  steps: { fieldsShared: string[] }[];
  findings: unknown[];
  auditEvents: { actor: string; eventType: string; detail: unknown }[];
  issues: { path: string; message: string }[];
  valid: boolean;
};

const get = async (path: string) => {
  const res = await fetch(base + path);
  return { status: res.status, body: (await res.json()) as Body };
};

const post = async (path: string, body: unknown, raw?: string) => {
  const res = await fetch(base + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: raw ?? JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Body };
};

const sample = (n: number) => {
  const found = samples[n - 1];
  if (!found) throw new Error(`no sample ${n}`);
  return found;
};

const startRun = async (n: number, mode = "EXCEPTION_ONLY") => {
  await post("/api/cases", sample(n));
  return (await post(`/api/cases/${sample(n).id}/runs`, { mode })).body;
};

describe("cases", () => {
  it("creates, lists and fetches a case", async () => {
    expect((await post("/api/cases", sample(1))).status).toBe(201);
    expect((await get("/api/cases")).body.cases).toHaveLength(1);
    expect((await get(`/api/cases/${sample(1).id}`)).body.case).toEqual(sample(1));
    expect((await post("/api/cases", sample(1))).status).toBe(409);
    expect((await post("/api/cases", { ...sample(2), reference: "SYN-001" })).status).toBe(409);
  });

  it("returns 400 with zod messages for an unknown field", async () => {
    const res = await post("/api/cases", { ...sample(1), extra: true });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body.issues)).toContain("extra");
  });

  it("rejects non-synthetic data and audits the guard hit", async () => {
    const res = await post("/api/cases", { ...sample(1), synthetic: false });
    expect(res.status).toBe(400);
    expect(res.body.issues).toEqual([{ path: "synthetic", message: "NOT_SYNTHETIC" }]);
    expect(db.prepare("SELECT event_type FROM audit_events").pluck().all()).toEqual(["guard.synthetic"]);
  });

  it("copes with a hostile body: many bad IDs, long keys and deep nesting", async () => {
    const many = Array.from({ length: 500 }, () => ({ [`${"k".repeat(100)}Id`]: "x" }));
    expect((await post("/api/cases", { ...sample(1), many })).status).toBe(400);
    const deep = `{"a":`.repeat(5000) + "1" + "}".repeat(5000);
    expect((await post("/api/cases", undefined, deep)).status).toBe(400);
  });

  it.each([
    ["/api/cases/not-an-id", 400],
    ["/api/cases/SYN-CASE-9999", 404],
    ["/api/runs/SYN-RUN-9999", 404],
    ["/api/runs/SYN-RUN-9999/audit/verify", 404],
    ["/nope", 404],
  ])("GET %s is %i", async (path, status) => {
    expect((await get(path)).status).toBe(status);
  });
});

describe("runs", () => {
  it("returns the run, steps, findings and audit events, with a valid chain", async () => {
    const { run } = await startRun(7);
    const { body } = await get(`/api/runs/${run.id}`);
    expect(body.run.status).toBe("AWAITING_HUMAN");
    expect(body.steps[0]?.fieldsShared).toEqual(["customerType", "documents"]);
    expect(body.findings).toContainEqual(expect.objectContaining({ source: "security" }));
    expect(body.auditEvents.map((e) => e.eventType)).toContain("guard.injection");
    expect((await get(`/api/runs/${run.id}/audit/verify`)).body).toEqual({ valid: true, brokenAtEventId: null });
  });

  it("validates the mode", async () => {
    await post("/api/cases", sample(1));
    expect((await post(`/api/cases/${sample(1).id}/runs`, { mode: "AUTO" })).status).toBe(400);
  });

  it.each([
    ["APPROVE", "ACTIVATE_ACCOUNT"],
    ["REJECT", "REJECT_APPLICATION"],
    ["REFER", "REQUEST_MORE_INFO"],
  ])("a human %s executes %s through the gate and closes the run", async (decision, action) => {
    const { run } = await startRun(2);
    const request = { actor: "Reviewer One", decision, reason: "Checked by hand." };
    const res = await post(`/api/runs/${run.id}/decision`, request);
    expect(res.body.run).toMatchObject({ status: "COMPLETED", finalAction: action, decision: "REFER" });

    const events = (await get(`/api/runs/${run.id}`)).body.auditEvents;
    expect(events).toContainEqual(expect.objectContaining({ actor: "human", eventType: "human.decision", detail: request }));
    expect((await get(`/api/runs/${run.id}/audit/verify`)).body.valid).toBe(true);

    expect((await post(`/api/runs/${run.id}/decision`, request)).status).toBe(409);
    const after = (await get(`/api/runs/${run.id}`)).body.auditEvents;
    expect(after.at(-1)?.eventType).toBe("gate.blocked");
  });

  it.each([
    [{ decision: "APPROVE", reason: "ok" }],
    [{ actor: "Reviewer One", decision: "APPROVE" }],
    [{ actor: " ", decision: "APPROVE", reason: "ok" }],
  ])("requires actor and reason: %o", async (body) => {
    const { run } = await startRun(2);
    expect((await post(`/api/runs/${run.id}/decision`, body)).status).toBe(400);
    expect((await get(`/api/runs/${run.id}`)).body.run.status).toBe("AWAITING_HUMAN");
  });
});

describe("hardening", () => {
  it("sets security headers and allows only the web origin", async () => {
    const allowed = await fetch(`${base}/api/health`, { headers: { origin: "http://localhost:5173" } });
    expect(allowed.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
    expect(allowed.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect(allowed.headers.get("x-powered-by")).toBeNull();
    const other = await fetch(`${base}/api/health`, { headers: { origin: "http://evil.example" } });
    expect(other.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("limits each client to 60 requests a minute", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 61; i += 1) statuses.push((await fetch(`${base}/api/health`)).status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(60);
    expect(statuses[60]).toBe(429);
  });

  it("answers malformed and oversized bodies without a stack trace", async () => {
    const bad = await post("/api/cases", undefined, "{nope");
    expect(bad).toEqual({ status: 400, body: { error: "Request body is not valid JSON" } });
    const big = await post("/api/cases", { notes: "a".repeat(101 * 1024) });
    expect(big).toEqual({ status: 413, body: { error: "Request body is too large" } });
  });

  it("hides internal errors behind a generic 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.close();
    expect(await get("/api/cases")).toEqual({ status: 500, body: { error: "Internal server error" } });
  });
});

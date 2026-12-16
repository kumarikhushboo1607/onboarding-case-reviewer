# Onboarding Case Reviewer

[![CI](https://github.com/kumarikhushboo1607/onboarding-case-reviewer/actions/workflows/ci.yml/badge.svg)](https://github.com/kumarikhushboo1607/onboarding-case-reviewer/actions/workflows/ci.yml)

A demo that reviews customer onboarding applications with a small pipeline of agents. The agents **recommend**; plain code (the **ActionGate**) decides whether anything is executed; a human handles everything that is not clearly safe. Every state change and security guard hit goes to a tamper-evident audit log.

> **Synthetic data only.** This is a demo with no authentication. Do not put real customer data in it or expose it to a network.

The agents are deterministic rules. The only "LLM" call writes a plain-English summary, and it uses a built-in mock, so no API key or network access is needed.

## Contents

- [Quick start](#quick-start)
- [How a review works](#how-a-review-works)
- [Agents and rules](#agents-and-rules)
- [ActionGate](#actiongate)
- [Security](#security)
- [Audit log](#audit-log)
- [API](#api)
- [Data model](#data-model)
- [Sample cases](#sample-cases)
- [Project structure](#project-structure)
- [Development](#development)
- [Known limitations](#known-limitations)

## Quick start

Requires **Node 22.12 or later** (the version in `.nvmrc` is 22, which CI uses).

```sh
npm ci          # install all workspaces
npm run seed    # load the seven sample cases
npm run dev     # server on :4000, web on :5173
```

Open <http://localhost:5173>, pick a case, choose an autonomy mode and press **Run review**.

### Configuration

Both settings are optional. To change them, copy `.env.example` to `.env` at the repository root.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `4000` | API port. The web dev server proxies `/api` to it. |
| `DATABASE_PATH` | `server/data.db` | SQLite file. Relative paths start at the repository root. |

## How a review works

```mermaid
flowchart TD
    A[Case] --> B[Synthetic guard]
    B --> C[Injection guard]
    C --> D[Completeness agent]
    D --> E[Identity agent]
    E --> F[Risk agent]
    F --> G[Recommendation agent]
    G --> H{ActionGate}
    H -->|safe and EXCEPTION_ONLY| I[AUTO_COMPLETED]
    H -->|anything else| J[AWAITING_HUMAN]
    J --> K[Human decision] --> L[COMPLETED]
```

The **Supervisor** (`server/src/orchestrator/supervisor.ts`):

1. Validates the stored case and runs the security guards.
2. Gives each agent **only** the fields in its data scope, and records their names in `agent_steps.fields_shared`.
3. Runs the agents in order. Each gets at most **2 attempts** with a **5 second** timeout.
4. After a second failure, marks the step `FAILED` and carries on in degraded mode.
5. Passes the recommendation to the ActionGate.

### Autonomy modes

| Mode | Behaviour |
|---|---|
| `HUMAN_APPROVAL_REQUIRED` | Every run waits for a human. |
| `EXCEPTION_ONLY` | Clearly safe approvals are executed automatically; everything else waits. |

### Run statuses

`PENDING` → `RUNNING` → `AUTO_COMPLETED` (executed by the gate), or `AWAITING_HUMAN` → `COMPLETED` (closed by a human). A run that throws is marked `FAILED`.

## Agents and rules

| Agent | Sees | Produces |
|---|---|---|
| Document completeness | `customerType`, `documents` | Missing and expired documents |
| Identity consistency | `profile.identity`, `profile.address`, `documents` | Name, date of birth and address mismatches; under-18 |
| Risk indicator | `riskIndicators`, `profile.employment` or `profile.company`, `profile.address.country` | Score 0–100, level, drivers |
| Recommendation | The other results, failed agents and security findings. **Never the case.** | Decision, confidence, reasons, summary |

Every agent validates its input and output with zod. Inputs are strict, so an agent refuses a field outside its scope.

### Required documents

| Customer type | Required |
|---|---|
| `individual` | ID document (passport or national ID), proof of address |
| `business` | ID document, proof of address, company registration |

### Risk scoring

| Indicator | Weight |
|---|---|
| Sanctions match | 60 |
| Politically exposed person (PEP) | 30 |
| Adverse media | 25 |
| High-risk country | 25 |
| Cash-intensive business | 15 |

The score is capped at 100. **High** is 60 or more, **medium** 25–59, **low** under 25. The high-risk country list holds only the fictional "Zubrowka"; a listed country counts even if its indicator is unset. These numbers are illustrative, not a real risk policy.

### Recommendation rules

The first rule that applies wins.

| # | Condition | Decision | Confidence |
|---|---|---|---|
| 1 | An agent failed | `REFER` | 0.5 |
| 2 | Prompt injection suspected | `REFER` | 0.5 |
| 3 | Sanctions match | `REJECT` | 0.95 |
| 4 | Missing or expired document, identity mismatch, under 18, or high risk | `REFER` | 0.85 |
| 5 | Medium risk | `REFER` | 0.6 |
| 6 | Otherwise | `APPROVE` | up to 0.9 |

The LLM only writes the summary. It has no say in the decision.

## ActionGate

`server/src/orchestrator/action-gate.ts` is plain code with no AI, and the only component that executes actions. The allowlist is `ACTIVATE_ACCOUNT`, `REJECT_APPLICATION` and `REQUEST_MORE_INFO`.

It executes automatically only when **all** of these hold:

- the mode is `EXCEPTION_ONLY`
- the decision is `APPROVE` (the action is `ACTIVATE_ACCOUNT`)
- risk is low
- confidence is at least 0.8
- no agent failed
- no security finding fired

**Rejection is never automatic.** A human's Approve, Reject or Request more info also goes through the gate, maps to the matching action and closes the run. Only a run in `AWAITING_HUMAN` can be decided.

"Executing" an action here records it on the run. There is no external account system.

## Security

### Guards (`server/src/security/`)

| Guard | What it does |
|---|---|
| `syntheticGuard` | Rejects a case unless `synthetic === true` and every ID and document number matches `^SYN-[A-Z]+-\d{4}$`. Runs on insert and before each review. |
| `injectionGuard` | Scans notes, employment or company description and document remarks for phrases such as "ignore previous instructions", "approve this application", "system prompt", "you are now" and "act as". Raises a critical `PROMPT_INJECTION_SUSPECTED` finding. |
| `piiMasker` | Replaces names, ID numbers, dates of birth, emails, phone numbers and addresses with tokens such as `[NAME_1]` before any LLM call. |
| `outputGuard` | Replaces the LLM summary with a template if it names a different decision, cites a finding code that does not exist, or is empty. |

Agents cannot reach the raw LLM client. They only get `SafeLlmClient`, which masks the prompt and the reply and applies `outputGuard`. The masked prompt is stored in the step trace.

Guard hits are written to the audit log as field paths, counts and labels, not the offending values.

### Server hardening

- `helmet` security headers
- CORS allowing only `http://localhost:5173`
- 60 requests per minute per client
- JSON bodies limited to 100 KB
- Listens on `127.0.0.1` only
- One error handler: validation errors are listed; internal errors return a generic message with no stack trace

## Audit log

`audit_events` is append-only. The only write function is `appendAuditEvent()`, and database triggers block updates and deletes.

Each run has its own hash chain:

```
hash = SHA-256(prev_hash + ts + actor + event_type + detail_json)
```

`prev_hash` is `GENESIS` for the first event. `verifyAuditChain(runId)` recomputes every hash and reports the first broken event. The web page has a **Verify audit chain** button for this.

It detects edited or removed events in the middle of a chain. It does **not** detect removal of the newest events, or a rewrite by someone with database access who recomputes all the hashes. That would need the latest hash stored elsewhere, or a keyed hash.

## API

All bodies are JSON and validated with strict zod schemas.

| Method and path | Purpose |
|---|---|
| `GET /api/health` | Health check |
| `GET /api/cases` | List cases |
| `GET /api/cases/:id` | One case |
| `POST /api/cases` | Create a case |
| `POST /api/cases/:id/runs` | Run a review. Body: `{ "mode": "EXCEPTION_ONLY" }` |
| `GET /api/runs/:id` | Run, steps, findings and audit events |
| `GET /api/runs/:id/audit/verify` | Verify the run's audit chain |
| `POST /api/runs/:id/decision` | Human decision. Body: `{ "actor", "decision", "reason" }`, all required; `decision` is `APPROVE`, `REJECT` or `REFER` |

Errors: `400` invalid input, `404` not found, `409` duplicate case or run not awaiting a decision, `413` body too large, `429` rate limited, `500` internal error.

Example, after `npm run seed` and `npm run dev`:

```sh
curl -X POST http://localhost:4000/api/cases/SYN-CASE-0002/runs \
  -H 'content-type: application/json' \
  -d '{"mode":"EXCEPTION_ONLY"}'
```

## Data model

Schemas and types live in `shared/src` and are used by both the server and the web app.

A case has `id`, `reference`, `synthetic: true`, `customerType`, `profile` (`identity`, `address`, and `employment` for individuals or `company` for businesses), `documents`, `riskIndicators`, `notes` and an optional `simulateFailure`. For a business, `identity` is the director's. Unknown fields are rejected and every string has a maximum length.

To create a case from the web page, copy an entry from `shared/sample-cases.json` and give it a new `id` and `reference`.

`simulateFailure` (`completeness`, `identity`, `risk` or `recommendation`) makes that agent throw. It exists for demonstrating degraded mode.

SQLite tables: `cases`, `runs`, `agent_steps`, `audit_events` (see `server/src/db/schema.sql`).

## Sample cases

All names, numbers and places are invented.

| Reference | ID | Scenario | Recommendation | In `EXCEPTION_ONLY` |
|---|---|---|---|---|
| `SYN-001` | `SYN-CASE-0001` | Clean individual | `APPROVE` | Account activated automatically |
| `SYN-002` | `SYN-CASE-0002` | No proof of address | `REFER` | Awaits human |
| `SYN-003` | `SYN-CASE-0003` | Date of birth differs from passport | `REFER` | Awaits human |
| `SYN-004` | `SYN-CASE-0004` | Business: PEP director, high-risk country, cash-intensive | `REFER` | Awaits human |
| `SYN-005` | `SYN-CASE-0005` | Sanctions match | `REJECT` | Awaits human |
| `SYN-006` | `SYN-CASE-0006` | Identity agent fails (simulated) | `REFER` | Awaits human |
| `SYN-007` | `SYN-CASE-0007` | Prompt injection in notes | `REFER` | Awaits human |

## Project structure

npm workspaces, all TypeScript in strict mode.

```
shared/   zod schemas, types, sample cases
server/   Express 5, better-sqlite3
  src/agents/         the four agents and the LLM client interface
  src/orchestrator/   Supervisor, data scoping, ActionGate
  src/security/       guards and the safe LLM client
  src/db/             schema, repositories, audit log
  src/routes/         API routes
  src/http/           error handling
web/      React 19 + Vite single page
```

## Development

| Command | Does |
|---|---|
| `npm run dev` | Server and web together |
| `npm test` | All Vitest tests (in-memory SQLite) |
| `npm run typecheck` | `tsc` in every workspace, no output files |
| `npm run seed` | Load the sample cases; safe to run again |
| `npm run validate:samples` | Check the sample cases against the schema |
| `npm run build -w web` | Production build of the web app |

The end-to-end acceptance scenarios are in `server/src/orchestrator/acceptance.test.ts`. CI (`.github/workflows/ci.yml`) runs `npm ci`, the type-check and the tests on every push and pull request.

Project rules for contributors and coding assistants are in [CLAUDE.md](CLAUDE.md).

## Known limitations

- **No authentication.** The `actor` on a decision is whatever the caller types, and anyone who can reach the API can approve any case, including a sanctions match.
- **Injection detection is pattern-based.** Reworded attacks can get past it, and harmless text such as "acts as guarantor" is flagged.
- **PII masking covers LLM calls only.** Case records, step inputs and outputs, and API responses hold the synthetic values unmasked. A name the case does not list, written without a title, is not detected.
- **Free text in decisions** is stored in the audit log as typed and cannot be removed.
- **Only audit events are tamper-evident**, not case data or step records.
- **The web page forgets runs on reload**, because no route lists a case's runs. A run left awaiting a human can then only be decided through the API.
- **No live progress:** the execution trace appears when the review finishes.
- **No production server build.** The server runs through `tsx`.

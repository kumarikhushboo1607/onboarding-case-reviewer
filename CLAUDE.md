# Onboarding Case Reviewer

npm workspaces monorepo: `shared` (zod schemas and types), `server` (Express, better-sqlite3), `web` (React, Vite). Node 22.

Commands: `npm run dev` (server :4000, web :5173), `npm test`, `npm run seed`, `npm run validate:samples`, `npm run typecheck`.

## Rules

- Strict TypeScript. No `any`, explicit or implicit; use `unknown` and narrow.
- Validate with zod at every API and agent boundary. Schemas used by both sides live in `shared`.
- Synthetic data only. IDs and document numbers match `^SYN-[A-Z]+-\d{4}# Onboarding Case Reviewer

npm workspaces monorepo: `shared` (zod schemas and types), `server` (Express, better-sqlite3), `web` (React, Vite). Node 22.

Commands: `npm run dev` (server :4000, web :5173), `npm test`, `npm run seed`, `npm run typecheck`.

## Rules

- Strict TypeScript. No `any`, explicit or implicit; use `unknown` and narrow.
- Validate with zod at every API and agent boundary. Schemas used by both sides live in `shared`.
- Synthetic data only.  (`SyntheticIdSchema`).
- Agents only recommend. Only the ActionGate executes actions.
- Write every state change and every guard hit to the audit log, in the same transaction as the change.
- Keep changes small and focused.

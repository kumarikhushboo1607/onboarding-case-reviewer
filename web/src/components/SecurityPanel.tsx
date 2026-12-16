import type { AuditEventView } from "@ocr/shared";
import { z } from "zod";
import { words } from "../format";

const LABELS: Record<string, string> = {
  "guard.synthetic": "Synthetic data guard",
  "guard.injection": "Prompt injection guard",
  "guard.pii_masked": "PII masked before the LLM call",
  "guard.output": "Output guard replaced the summary",
  "gate.held": "Action gate held the case",
  "gate.blocked": "Action gate blocked an action",
  "run.degraded": "Agent failed: degraded mode",
};

const DetailSchema = z.looseObject({
  evidence: z.array(z.object({ path: z.string(), value: z.unknown() })).optional(),
  violations: z.array(z.unknown()).optional(),
  counts: z.record(z.string(), z.number()).optional(),
  guards: z.array(z.string()).optional(),
  agentName: z.string().optional(),
  attempts: z.number().optional(),
  reason: z.string().optional(),
  action: z.string().optional(),
});

function describe(detail: unknown): string {
  const parsed = DetailSchema.safeParse(detail);
  if (!parsed.success) return JSON.stringify(detail);
  const { evidence, violations, counts, guards, agentName, attempts, reason, action } = parsed.data;
  if (evidence) return evidence.map((e) => `${e.path} (${String(e.value)})`).join(", ");
  if (violations) return violations.map((v) => (typeof v === "string" ? v : JSON.stringify(v))).join(", ");
  if (counts) return Object.entries(counts).map(([kind, n]) => `${n} ${kind}`).join(", ");
  if (guards) return guards.map(words).join(", ");
  if (agentName) return `${agentName} failed after ${attempts} attempts`;
  return [action, reason && words(reason)].filter(Boolean).join(": ");
}

export function SecurityPanel({ events }: { events: AuditEventView[] }) {
  const fired = events.filter((event) => event.eventType in LABELS);
  return (
    <section>
      <h3>Security</h3>
      {fired.length === 0 ? (
        <p className="muted">No guards fired.</p>
      ) : (
        <ul className="guards">
          {fired.map((event) => (
            <li key={event.id}>
              <strong>{LABELS[event.eventType]}</strong> <code>{event.eventType}</code>
              <div>{describe(event.detail)}</div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

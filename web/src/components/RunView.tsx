import {
  AgentNameSchema,
  LlmCallTraceSchema,
  RecommendationResultSchema,
  RiskIndicatorResultSchema,
  type AgentName,
  type AgentStep,
  type RunDetail,
} from "@ocr/shared";
import { z } from "zod";
import { duration, words } from "../format";
import { AuditLog } from "./AuditLog";
import { DecisionForm } from "./DecisionForm";
import { SecurityPanel } from "./SecurityPanel";

const succeeded = (steps: AgentStep[], agent: AgentName) =>
  steps.find((step) => step.agentName === agent && step.status === "SUCCEEDED");

function Trace({ steps }: { steps: AgentStep[] }) {
  return (
    <section>
      <h3>Execution trace</h3>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Agent</th>
              <th>Attempt</th>
              <th>Status</th>
              <th>Duration</th>
              <th>Fields shared</th>
            </tr>
          </thead>
          <tbody>
            {steps.map((step, index) => (
              <tr key={step.id}>
                <td>{index + 1}</td>
                <td>{words(step.agentName)}</td>
                <td>{step.attempt}</td>
                <td>
                  <span className={`badge ${step.status}`}>{words(step.status)}</span>
                  {step.error && <div className="bad">{step.error}</div>}
                </td>
                <td>{duration(step.startedAt, step.finishedAt)}</td>
                <td>{step.fieldsShared.join(", ") || "no case fields"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Findings({ detail }: { detail: RunDetail }) {
  const risk = RiskIndicatorResultSchema.safeParse(succeeded(detail.steps, "risk")?.output);
  const sources = ["security" as const, ...AgentNameSchema.options];

  return (
    <section>
      <h3>Findings</h3>
      {sources.map((source) => {
        const findings = detail.findings.filter((item) => item.source === source);
        const failed = source !== "security" && !succeeded(detail.steps, source);
        // Security and recommendation appear only when they add something of their own.
        if (findings.length === 0 && (source === "security" || source === "recommendation")) return null;
        return (
          <div key={source}>
            <h4>
              {source === "security" ? "Security scan" : words(source)}
              {source === "risk" && risk.success && (
                <small>
                  {" "}
                  score {risk.data.score}/100, {risk.data.level}
                </small>
              )}
            </h4>
            {findings.length === 0 && (
              <p className="muted">{failed ? "No result: the agent failed." : "No findings."}</p>
            )}
            {findings.map(({ finding }, index) => (
              <div key={index} className={`finding ${finding.severity}`}>
                <span className="badge">{words(finding.severity)}</span> <code>{finding.code}</code>
                <p>{finding.message}</p>
                {finding.evidence.map((evidence, i) => (
                  <div key={i} className="evidence">
                    <code>{evidence.path}</code> = {JSON.stringify(evidence.value)}
                  </div>
                ))}
              </div>
            ))}
          </div>
        );
      })}
    </section>
  );
}

function MaskedPrompt({ steps }: { steps: AgentStep[] }) {
  const calls = steps.flatMap((step) => {
    const parsed = z.array(LlmCallTraceSchema).safeParse(step.trace);
    return parsed.success ? parsed.data.map((call) => ({ step, call })) : [];
  });
  return (
    <section>
      <h3>Masked prompt sent to the LLM</h3>
      {calls.length === 0 && <p className="muted">No LLM call was made.</p>}
      {calls.map(({ step, call }, index) => (
        <div key={index}>
          <pre>{JSON.stringify(call.maskedPrompt, null, 2)}</pre>
          <p className="muted">
            Attempt {step.attempt}. Output check: {call.outputGuard ? (call.outputGuard.passed ? "passed" : "failed, template used") : "no reply"}.
          </p>
        </div>
      ))}
    </section>
  );
}

function Recommendation({ steps }: { steps: AgentStep[] }) {
  const parsed = RecommendationResultSchema.safeParse(succeeded(steps, "recommendation")?.output);
  if (!parsed.success) {
    return (
      <section>
        <h3>Recommendation</h3>
        <p className="bad">No recommendation was produced.</p>
      </section>
    );
  }
  const { decision, confidence, reasons, summary } = parsed.data;
  return (
    <section>
      <h3>Recommendation</h3>
      <p>
        <span className={`badge ${decision}`}>{words(decision)}</span> confidence {Math.round(confidence * 100)}%
      </p>
      <p>{summary}</p>
      <ul>
        {reasons.map((reason, index) => (
          <li key={index}>
            <code>{reason.findingCode}</code> {reason.explanation}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function RunView({ detail, onDecided }: { detail: RunDetail; onDecided: () => Promise<void> }) {
  const { run, steps, auditEvents } = detail;
  return (
    <>
      <section>
        <h2>
          Run <small>{run.id}</small>
        </h2>
        <p>
          <span className={`badge ${run.status}`}>{words(run.status)}</span> {words(run.autonomyMode)}
          {run.finalAction && (
            <>
              {" "}
              · Action executed: <strong>{words(run.finalAction)}</strong>
            </>
          )}
        </p>
      </section>
      <Trace steps={steps} />
      <SecurityPanel events={auditEvents} />
      <Findings detail={detail} />
      <MaskedPrompt steps={steps} />
      <Recommendation steps={steps} />
      {run.status === "AWAITING_HUMAN" && <DecisionForm runId={run.id} onDecided={onDecided} />}
      <AuditLog runId={run.id} events={auditEvents} />
    </>
  );
}

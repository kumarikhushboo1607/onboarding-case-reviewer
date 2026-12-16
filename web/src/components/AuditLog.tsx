import type { AuditEventView, ChainVerification } from "@ocr/shared";
import { useState } from "react";
import { api } from "../api";
import { time, words } from "../format";
import { ErrorBox } from "./ErrorBox";

export function AuditLog({ runId, events }: { runId: string; events: AuditEventView[] }) {
  const [result, setResult] = useState<(ChainVerification & { checked: number }) | null>(null);
  const [error, setError] = useState<unknown>(null);

  const verify = async () => {
    setError(null);
    setResult(null);
    try {
      setResult({ ...(await api.verifyAudit(runId)), checked: events.length });
    } catch (failure) {
      setError(failure);
    }
  };

  // A result for a shorter log says nothing about events added since.
  const current = result?.checked === events.length ? result : null;

  return (
    <section>
      <h3>Audit log</h3>
      <button type="button" onClick={() => void verify()}>
        Verify audit chain
      </button>{" "}
      <span role="status">
        {current?.valid === true && <strong className="ok">Chain valid</strong>}
        {current?.valid === false && <strong className="bad">Chain broken at {current.brokenAtEventId}</strong>}
      </span>
      <ErrorBox error={error} />
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Event</th>
              <th>Time</th>
              <th>Actor</th>
              <th>Type</th>
              <th>Detail</th>
              <th>Hash</th>
            </tr>
          </thead>
          <tbody>
            {events.map((event) => (
              <tr key={event.id} className={current?.brokenAtEventId === event.id ? "broken" : undefined}>
                <td>{event.id}</td>
                <td>{time(event.ts)}</td>
                <td>{words(event.actor)}</td>
                <td>
                  <code>{event.eventType}</code>
                </td>
                <td className="detail">{JSON.stringify(event.detail)}</td>
                <td>
                  <code title={event.hash}>{event.hash.slice(0, 10)}…</code>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

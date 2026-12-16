import type { Decision } from "@ocr/shared";
import { useRef, useState } from "react";
import { api } from "../api";
import { ErrorBox } from "./ErrorBox";

const BUTTONS: { decision: Decision; label: string }[] = [
  { decision: "APPROVE", label: "Approve" },
  { decision: "REJECT", label: "Reject" },
  { decision: "REFER", label: "Request more info" },
];

export function DecisionForm({ runId, onDecided }: { runId: string; onDecided: () => Promise<void> }) {
  const form = useRef<HTMLFormElement>(null);
  const [actor, setActor] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const decide = async (decision: Decision) => {
    if (!form.current?.reportValidity()) return;
    setBusy(true);
    setError(null);
    try {
      await api.decide(runId, { actor, decision, reason });
      await onDecided();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="decision">
      <h3>Your decision</h3>
      <form ref={form} onSubmit={(e) => e.preventDefault()}>
        <label>
          Your name
          <input value={actor} onChange={(e) => setActor(e.target.value)} maxLength={100} required />
        </label>
        <label>
          Reason (kept in the audit log, so leave out personal details)
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} rows={3} required />
        </label>
        <div className="buttons">
          {BUTTONS.map(({ decision, label }) => (
            <button key={decision} type="button" disabled={busy} onClick={() => void decide(decision)}>
              {label}
            </button>
          ))}
        </div>
      </form>
      <ErrorBox error={error} />
    </section>
  );
}

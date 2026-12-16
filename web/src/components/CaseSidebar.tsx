import type { OnboardingCase } from "@ocr/shared";
import { useState, type FormEvent } from "react";
import { api } from "../api";
import { words } from "../format";
import { ErrorBox } from "./ErrorBox";

type Props = {
  cases: OnboardingCase[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onCreated: (created: OnboardingCase) => void;
};

export function CaseSidebar({ cases, selectedId, onSelect, onCreated }: Props) {
  const [open, setOpen] = useState(false);
  const [json, setJson] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onCreated(await api.createCase(json));
      setJson("");
      setOpen(false);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="sidebar">
      <h2>Cases</h2>
      <button type="button" onClick={() => setOpen(!open)}>
        {open ? "Cancel" : "Create case"}
      </button>
      {open && (
        <form onSubmit={submit}>
          <label>
            Case JSON (synthetic data only)
            <textarea value={json} onChange={(e) => setJson(e.target.value)} rows={12} spellCheck={false} required />
          </label>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? "Saving…" : "Save case"}
          </button>
          <ErrorBox error={error} />
        </form>
      )}
      <ul className="case-list">
        {cases.map((item) => (
          <li key={item.id}>
            <button type="button" aria-current={item.id === selectedId} onClick={() => onSelect(item.id)}>
              <strong>{item.reference}</strong> {item.profile.identity.name}
              <small>{words(item.customerType)}</small>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}

import type { OnboardingCase } from "@ocr/shared";
import { useEffect, useState } from "react";
import { api } from "./api";
import { CaseSidebar } from "./components/CaseSidebar";
import { CaseWorkspace } from "./components/CaseWorkspace";
import { ErrorBox } from "./components/ErrorBox";

export function App() {
  const [cases, setCases] = useState<OnboardingCase[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** The latest run started for each case, while the page stays open. */
  const [runIds, setRunIds] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    api.listCases().then(setCases).catch(setError);
  }, []);

  const selected = cases.find((item) => item.id === selectedId);

  return (
    <>
      <header>
        <h1>Onboarding Case Reviewer</h1>
      </header>
      <div className="layout">
        <CaseSidebar
          cases={cases}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onCreated={(created) => {
            setCases((all) => [...all, created].sort((a, b) => a.id.localeCompare(b.id)));
            setSelectedId(created.id);
          }}
        />
        <main>
          <ErrorBox error={error} />
          {selected ? (
            <CaseWorkspace
              key={selected.id}
              item={selected}
              runId={runIds[selected.id]}
              onRun={(runId) => setRunIds((all) => ({ ...all, [selected.id]: runId }))}
            />
          ) : (
            <p className="muted">Select a case to review.</p>
          )}
        </main>
      </div>
    </>
  );
}

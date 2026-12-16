import { AutonomyModeSchema, type AutonomyMode, type OnboardingCase, type RunDetail } from "@ocr/shared";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { words } from "../format";
import { CaseDetails } from "./CaseDetails";
import { ErrorBox } from "./ErrorBox";
import { RunView } from "./RunView";

type Props = {
  item: OnboardingCase;
  runId: string | undefined;
  onRun: (runId: string) => void;
};

/** Mounted with key={item.id}, so its state never carries over to another case. */
export function CaseWorkspace({ item, runId, onRun }: Props) {
  const [mode, setMode] = useState<AutonomyMode>("HUMAN_APPROVAL_REQUIRED");
  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (id: string) => {
    try {
      setDetail(await api.getRun(id));
    } catch (failure) {
      setError(failure);
    }
  }, []);

  useEffect(() => {
    if (runId) void load(runId);
  }, [runId, load]);

  const review = async () => {
    setBusy(true);
    setError(null);
    setDetail(null);
    try {
      onRun((await api.startRun(item.id, mode)).id);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <CaseDetails item={item} />
      <section className="toolbar">
        <label>
          Autonomy mode
          <select value={mode} onChange={(e) => setMode(AutonomyModeSchema.parse(e.target.value))}>
            {AutonomyModeSchema.options.map((option) => (
              <option key={option} value={option}>
                {words(option)}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="primary" disabled={busy} onClick={() => void review()}>
          {busy ? "Running…" : "Run review"}
        </button>
      </section>
      <ErrorBox error={error} />
      {detail && <RunView key={detail.run.id} detail={detail} onDecided={() => load(detail.run.id)} />}
    </>
  );
}

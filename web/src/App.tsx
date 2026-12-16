import { useEffect, useState } from "react";
import { HealthSchema } from "@ocr/shared";

export function App() {
  const [status, setStatus] = useState("checking…");

  useEffect(() => {
    fetch("/api/health")
      .then((res) => res.json())
      .then((body: unknown) => setStatus(HealthSchema.parse(body).status))
      .catch(() => setStatus("unreachable"));
  }, []);

  return (
    <main>
      <h1>Onboarding Case Reviewer</h1>
      <p>API: {status}</p>
    </main>
  );
}

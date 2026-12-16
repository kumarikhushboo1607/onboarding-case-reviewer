import { ApiError } from "../api";

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <div className="error" role="alert">
      <strong>{error instanceof Error ? error.message : "Something went wrong"}</strong>
      {error instanceof ApiError && error.issues.length > 0 && (
        <ul>
          {error.issues.map((issue, index) => (
            <li key={index}>
              <code>{issue.path || "(body)"}</code>: {issue.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** "AWAITING_HUMAN" or "proof_of_address" to readable words. */
export const words = (text: string): string => {
  const spaced = text.replaceAll("_", " ").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

export function duration(startedAt: string, finishedAt: string | null): string {
  if (finishedAt === null) return "running";
  const ms = Date.parse(finishedAt) - Date.parse(startedAt);
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export const time = (iso: string): string => new Date(iso).toLocaleTimeString();

/** Human-readable job duration for UI (e.g. `45 s`, `12.3 min`). */
export function formatJobDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return "—";
  }
  if (seconds < 60) {
    return `${Math.max(1, Math.ceil(seconds))} s`;
  }
  return `${(seconds / 60).toFixed(1)} min`;
}

/** Wall-clock elapsed for live timers (allows 0 s). */
export function formatElapsed(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return "0 s";
  }
  if (seconds < 60) {
    return `${Math.floor(seconds)} s`;
  }
  return `${(seconds / 60).toFixed(1)} min`;
}

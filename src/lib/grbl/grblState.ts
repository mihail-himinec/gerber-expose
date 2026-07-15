/** Known GRBL / FluidNC realtime state names (case-insensitive). */
const GRBL_STATE_KEYS = [
  "idle",
  "run",
  "hold",
  "jog",
  "alarm",
  "door",
  "check",
  "home",
  "sleep",
] as const;

export type GrblStateKey = (typeof GRBL_STATE_KEYS)[number];

export function parseGrblStateName(raw: string): { key: string; suffix: string } {
  const trimmed = raw.trim();
  const colon = trimmed.indexOf(":");
  const base = (colon >= 0 ? trimmed.slice(0, colon) : trimmed).trim();
  const suffix = colon >= 0 ? trimmed.slice(colon + 1).trim() : "";
  return { key: base.toLowerCase(), suffix };
}

export function isGrblStateKey(key: string): key is GrblStateKey {
  return (GRBL_STATE_KEYS as readonly string[]).includes(key);
}

/** Localize a GRBL status state (`Idle`, `Hold:0`, …). */
export function formatGrblState(
  raw: string,
  localize: (key: GrblStateKey) => string,
): string {
  const { key, suffix } = parseGrblStateName(raw);
  const label = isGrblStateKey(key) ? localize(key) : raw.trim();
  return suffix ? `${label}:${suffix}` : label;
}

/** Localize without the sub-state suffix — for compact UI like the toolbar chip. */
export function formatGrblStateShort(
  raw: string,
  localize: (key: GrblStateKey) => string,
): string {
  const { key } = parseGrblStateName(raw);
  return isGrblStateKey(key) ? localize(key) : raw.trim();
}

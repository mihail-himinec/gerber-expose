/**
 * What the laser physically does with the copper layer:
 * - engrave: process the copper image itself (photoresist exposure / direct mark).
 * - isolation: ablate a thin channel around copper, leaving traces/pours intact.
 * - clear: ablate ALL copper except traces/pours (negative = board − copper).
 */
export type ProcessMode = "engrave" | "isolation" | "clear";

export const PROCESS_MODES: ProcessMode[] = ["engrave", "clear", "isolation"];

export const DEFAULT_PROCESS_MODE: ProcessMode = "engrave";

export const PROCESS_MODE_I18N_KEY: Record<ProcessMode, string> = {
  engrave: "exposure.processEngrave",
  isolation: "exposure.processIsolation",
  clear: "exposure.processClear",
};

export function isProcessMode(value: string): value is ProcessMode {
  return PROCESS_MODES.includes(value as ProcessMode);
}

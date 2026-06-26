export type DisplayUnit = "mm" | "inch" | "mil";

export const MM_PER_INCH = 25.4;
export const MM_PER_MIL = MM_PER_INCH / 1000;
export const MILS_PER_INCH = 1000;

export function fromMm(valueMm: number, unit: DisplayUnit): number {
  switch (unit) {
    case "inch":
      return valueMm / MM_PER_INCH;
    case "mil":
      return valueMm / MM_PER_MIL;
    default:
      return valueMm;
  }
}

export function toMm(value: number, unit: DisplayUnit): number {
  switch (unit) {
    case "inch":
      return value * MM_PER_INCH;
    case "mil":
      return value * MM_PER_MIL;
    default:
      return value;
  }
}

export function formatCoord(valueMm: number, unit: DisplayUnit): string {
  const value = fromMm(valueMm, unit);
  switch (unit) {
    case "inch":
      return value.toFixed(4);
    case "mil":
      return value.toFixed(1);
    default:
      return value.toFixed(3);
  }
}

export function unitLabel(unit: DisplayUnit): string {
  switch (unit) {
    case "inch":
      return "in";
    case "mil":
      return "mil";
    default:
      return "mm";
  }
}

export function unitDisplayName(unit: DisplayUnit): string {
  switch (unit) {
    case "inch":
      return "INCH";
    case "mil":
      return "MIL";
    default:
      return "MM";
  }
}

export function defaultGridStep(unit: DisplayUnit): number {
  switch (unit) {
    case "inch":
      return 0.1;
    case "mil":
      return 10;
    default:
      return 1;
  }
}

export const GRID_STEP_OPTIONS: Record<DisplayUnit, number[]> = {
  mm: [0.1, 0.5, 1, 2, 5],
  inch: [0.01, 0.05, 0.1, 0.25, 0.5],
  mil: [1, 5, 10, 25, 50, 100],
};

import type { MachineProfile } from "./profile";

export interface JobBoundsRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface JobBoundsWarning {
  /** `oversize`: bigger than the bed even if repositioned. `outside`: fits but is placed past the envelope. */
  reason: "oversize" | "outside";
  jobWidthMm: number;
  jobHeightMm: number;
  workWidthMm: number;
  workHeightMm: number;
}

type WorkArea = Pick<MachineProfile, "workWidthMm" | "workHeightMm">;

/**
 * Compare a job's XY extent against the machine work area.
 * Returns `null` when the job fits inside `[0..W] × [0..H]`, otherwise a warning.
 * Work origin is assumed at (0,0) with positive axes (typical homed GRBL bed).
 */
export function checkJobBounds(
  bounds: JobBoundsRect,
  { workWidthMm, workHeightMm }: WorkArea,
): JobBoundsWarning | null {
  const jobWidthMm = bounds.maxX - bounds.minX;
  const jobHeightMm = bounds.maxY - bounds.minY;

  const oversize = jobWidthMm > workWidthMm || jobHeightMm > workHeightMm;
  const outside =
    bounds.minX < 0 ||
    bounds.minY < 0 ||
    bounds.maxX > workWidthMm ||
    bounds.maxY > workHeightMm;

  if (!oversize && !outside) {
    return null;
  }

  return {
    reason: oversize ? "oversize" : "outside",
    jobWidthMm,
    jobHeightMm,
    workWidthMm,
    workHeightMm,
  };
}

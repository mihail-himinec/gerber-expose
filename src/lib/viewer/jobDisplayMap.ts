import type { GcodeJob } from "../cam/gcode";
import type { EngraveChain } from "../cam/serpentine";

/** Map a G-code work XY point (mm) onto display (source) coordinates used by CAM chains. */
export function jobMmToDisplay(
  xMm: number,
  yMm: number,
  job: Pick<GcodeJob, "bounds">,
  displayChains: EngraveChain[],
): [number, number] | null {
  const { minX, minY, maxX, maxY } = job.bounds;
  const w = maxX - minX;
  const h = maxY - minY;
  if (!(w > 0) || !(h > 0) || displayChains.length === 0) {
    return null;
  }

  let dMinX = Infinity;
  let dMinY = Infinity;
  let dMaxX = -Infinity;
  let dMaxY = -Infinity;
  for (const chain of displayChains) {
    for (const [x, y] of chain.points) {
      if (x < dMinX) dMinX = x;
      if (y < dMinY) dMinY = y;
      if (x > dMaxX) dMaxX = x;
      if (y > dMaxY) dMaxY = y;
    }
  }
  if (!Number.isFinite(dMinX)) {
    return null;
  }

  return [
    dMinX + ((xMm - minX) / w) * (dMaxX - dMinX),
    dMaxY - ((yMm - minY) / h) * (dMaxY - dMinY),
  ];
}

/** Total G1 XY cut distance in the motion model (mm). */
export function gcodeSimCutLengthMm(motion: { keyframes: { cutDistMm: number }[] }): number {
  const last = motion.keyframes[motion.keyframes.length - 1];
  return last?.cutDistMm ?? 0;
}

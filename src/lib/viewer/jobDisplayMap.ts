import type { GcodeJob } from "../cam/gcode";
import type { EngraveChain } from "../cam/serpentine";
import { mmToSourceUnits, type SourceUnits } from "../gerber/sourceUnits";

function displayChainBounds(displayChains: EngraveChain[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} | null {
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
  return { minX: dMinX, minY: dMinY, maxX: dMaxX, maxY: dMaxY };
}

/**
 * Map a G-code work XY point (mm) onto display (source) coordinates used by CAM chains.
 *
 * When the job records an origin anchor (board outline BL → machine place), mapping is
 * exact so work zero lands on the physical board corner. Otherwise fall back to
 * stretching job.bounds onto the display-chain bbox.
 */
export function jobMmToDisplay(
  xMm: number,
  yMm: number,
  job: Pick<GcodeJob, "bounds" | "originAnchorMm">,
  displayChains: EngraveChain[],
  sourceUnits: SourceUnits = "mm",
): [number, number] | null {
  const anchor = job.originAnchorMm;
  if (anchor) {
    // machine = plotMm + (place - anchor)  ⇒  plotMm = machine - place + anchor
    const plotXMm = xMm - anchor.placeX + anchor.x;
    const plotYMm = yMm - anchor.placeY + anchor.y;
    return [
      mmToSourceUnits(plotXMm, sourceUnits),
      -mmToSourceUnits(plotYMm, sourceUnits),
    ];
  }

  const { minX, minY, maxX, maxY } = job.bounds;
  const w = maxX - minX;
  const h = maxY - minY;
  if (!(w > 0) || !(h > 0) || displayChains.length === 0) {
    return null;
  }

  const d = displayChainBounds(displayChains);
  if (!d) {
    return null;
  }

  return [
    d.minX + ((xMm - minX) / w) * (d.maxX - d.minX),
    d.maxY - ((yMm - minY) / h) * (d.maxY - d.minY),
  ];
}

/** Total G1 XY cut distance in the motion model (mm). */
export function gcodeSimCutLengthMm(motion: { keyframes: { cutDistMm: number }[] }): number {
  const last = motion.keyframes[motion.keyframes.length - 1];
  return last?.cutDistMm ?? 0;
}

/**
 * Map cumulative cut distance onto one display loop.
 * Multi Z-pass jobs re-trace the same XY; preview paints each pass over the contour
 * instead of stretching all passes across a single lap.
 */
export function traveledOnLoopedPath(
  cutDistMm: number,
  totalCutMm: number,
  loopLengthMm: number,
  pathLength: number,
): number {
  if (!(pathLength > 0)) {
    return 0;
  }

  const multiPass = loopLengthMm > 1e-6 && totalCutMm > loopLengthMm * 1.02;
  if (!multiPass) {
    if (!(totalCutMm > 1e-6)) {
      return Math.max(0, Math.min(pathLength, cutDistMm));
    }
    return Math.max(0, Math.min(1, cutDistMm / totalCutMm)) * pathLength;
  }

  if (cutDistMm >= totalCutMm - 1e-9) {
    return pathLength;
  }

  const into = cutDistMm % loopLengthMm;
  // Exact pass boundary: `%` is 0 — treat as end of the completed lap.
  if (into < 1e-9 && cutDistMm > 1e-9) {
    return pathLength;
  }

  return (into / loopLengthMm) * pathLength;
}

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

export interface LoopPassProgress {
  /** Fully finished XY laps (0-based count). */
  completedPasses: number;
  /** Distance along the display path within the current lap. */
  traveledInPass: number;
  /** Estimated total Z/XY pass count. */
  passCount: number;
  multiPass: boolean;
}

/**
 * Split cumulative cut distance into completed laps + progress on the current lap.
 * Multi Z-pass jobs re-trace the same XY; preview keeps prior laps and paints the
 * active one on top (optionally in another color).
 */
export function loopPassProgress(
  cutDistMm: number,
  totalCutMm: number,
  loopLengthMm: number,
  pathLength: number,
): LoopPassProgress {
  if (!(pathLength > 0)) {
    return { completedPasses: 0, traveledInPass: 0, passCount: 1, multiPass: false };
  }

  const multiPass = loopLengthMm > 1e-6 && totalCutMm > loopLengthMm * 1.02;
  if (!multiPass) {
    const traveled =
      totalCutMm > 1e-6
        ? Math.max(0, Math.min(1, cutDistMm / totalCutMm)) * pathLength
        : Math.max(0, Math.min(pathLength, cutDistMm));
    return {
      completedPasses: 0,
      traveledInPass: traveled,
      passCount: 1,
      multiPass: false,
    };
  }

  const passCount = Math.max(1, Math.round(totalCutMm / loopLengthMm));
  if (cutDistMm >= totalCutMm - 1e-9) {
    return {
      completedPasses: passCount - 1,
      traveledInPass: pathLength,
      passCount,
      multiPass: true,
    };
  }

  const completedPasses = Math.min(passCount - 1, Math.floor(cutDistMm / loopLengthMm + 1e-12));
  const into = cutDistMm - completedPasses * loopLengthMm;
  return {
    completedPasses,
    traveledInPass: Math.max(0, Math.min(1, into / loopLengthMm)) * pathLength,
    passCount,
    multiPass: true,
  };
}

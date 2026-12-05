import { offsetClosedEach } from "./boardPlan";
import type { Point } from "./extractGeometry";
import type { ExposureCamParams } from "./exposurePitch";

export function junctionToleranceFromPitch(pitch: number): number {
  return Math.max(pitch * 0.45, 5e-5);
}

/** Longest buffered contour — preferred clip outline for a thin-trace corridor. */
export function longestTraceCorridor(contours: Point[][]): Point[] | null {
  let best: Point[] | null = null;
  for (const contour of contours) {
    if (contour.length < 3) {
      continue;
    }
    if (!best || contour.length > best.length) {
      best = contour;
    }
  }
  return best;
}

/** Margin used when inflating a corridor before clipping a thin-trace fill. */
export function traceClipMargin(params: ExposureCamParams): number {
  const pitch = Math.max(params.rowStep, 1e-6);
  const spotRadius = Math.max(params.spotRadius, pitch * 0.25);
  return Math.max(spotRadius * 0.4, pitch * 0.12);
}

/** Inflate every corridor once. Null when the kernel is not loaded. */
export function inflateTraceCorridors(corridors: Point[][], margin: number): Point[][] | null {
  return offsetClosedEach(corridors, margin);
}

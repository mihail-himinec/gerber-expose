import type { TraceElement } from "./exposureElements";
import type { Point } from "./extractGeometry";

function pointsNear(a: Point, b: Point, tolerance: number): boolean {
  return Math.hypot(a[0] - b[0], a[1] - b[1]) <= tolerance;
}

function dedupeJoin(a: Point[], b: Point[]): Point[] {
  if (a.length === 0) {
    return b;
  }
  if (b.length === 0) {
    return a;
  }
  const last = a[a.length - 1];
  const first = b[0];
  if (Math.hypot(last[0] - first[0], last[1] - first[1]) < 1e-9) {
    return [...a, ...b.slice(1)];
  }
  return [...a, ...b];
}

function tryMergeTraces(
  a: TraceElement,
  b: TraceElement,
  tolerance: number,
): TraceElement | null {
  if (a.closed || b.closed || Math.abs(a.width - b.width) > 1e-9) {
    return null;
  }

  const aLine = a.centerline;
  const bLine = b.centerline;
  if (aLine.length < 2 || bLine.length < 2) {
    return null;
  }

  const a0 = aLine[0];
  const a1 = aLine[aLine.length - 1];
  const b0 = bLine[0];
  const b1 = bLine[bLine.length - 1];

  if (pointsNear(a1, b0, tolerance)) {
    return { ...a, centerline: dedupeJoin(aLine, bLine) };
  }
  if (pointsNear(a1, b1, tolerance)) {
    return { ...a, centerline: dedupeJoin(aLine, [...bLine].reverse()) };
  }
  if (pointsNear(a0, b0, tolerance)) {
    return { ...a, centerline: dedupeJoin([...aLine].reverse(), bLine) };
  }
  if (pointsNear(a0, b1, tolerance)) {
    return { ...a, centerline: dedupeJoin(bLine, aLine) };
  }

  return null;
}

/** Join subchains split by pen-up at the same stroke width — restores one centerline per bend. */
export function mergeConnectedTraces(traces: TraceElement[], tolerance: number): TraceElement[] {
  const merged: TraceElement[] = traces.map((trace) => ({
    ...trace,
    centerline: [...trace.centerline],
  }));

  let changed = true;
  while (changed) {
    changed = false;
    outer: for (let i = 0; i < merged.length; i += 1) {
      for (let j = i + 1; j < merged.length; j += 1) {
        const combined = tryMergeTraces(merged[i], merged[j], tolerance);
        if (combined) {
          merged[i] = combined;
          merged.splice(j, 1);
          changed = true;
          break outer;
        }
      }
    }
  }

  return merged;
}

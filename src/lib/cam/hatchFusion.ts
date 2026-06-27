import type { HatchSegment } from "./hatch";
import { bridgeSegmentGaps } from "./raster";

/**
 * Colinear hatch fusion (EasyTrace-style): snap rows to pitch grid, bridge spot-sized
 * gaps, then merge overlapping intervals on the same scanline.
 */
export function fuseHatchSegments(
  segments: HatchSegment[],
  pitch: number,
  bridgeGap: number,
): HatchSegment[] {
  if (segments.length === 0) {
    return [];
  }

  const yQuantum = Math.max(pitch * 0.02, 1e-6);
  const snapped = segments.map((segment) => ({
    ...segment,
    y1: snapToPitchGrid(segment.y1, pitch),
    y2: snapToPitchGrid(segment.y2, pitch),
  }));

  const bridged = bridgeSegmentGaps(snapped, bridgeGap);
  return mergeOverlappingRowSegments(bridged, yQuantum);
}

function snapToPitchGrid(y: number, pitch: number): number {
  return Math.round(y / pitch) * pitch;
}

function mergeOverlappingRowSegments(segments: HatchSegment[], yTol: number): HatchSegment[] {
  const byRow = new Map<number, HatchSegment[]>();

  for (const segment of segments) {
    const key = Math.round(segment.y1 / yTol);
    const row = byRow.get(key) ?? [];
    row.push(segment);
    byRow.set(key, row);
  }

  const merged: HatchSegment[] = [];

  for (const row of byRow.values()) {
    const intervals = row.map((segment) => ({
      x1: Math.min(segment.x1, segment.x2),
      x2: Math.max(segment.x1, segment.x2),
      y: segment.y1,
    }));
    intervals.sort((a, b) => a.x1 - b.x1);

    if (intervals.length === 0) {
      continue;
    }

    let current = intervals[0];
    for (let i = 1; i < intervals.length; i += 1) {
      const next = intervals[i];
      // Only merge overlapping/touching intervals — never bridge scanline gaps between lobes.
      if (next.x1 <= current.x2 + yTol * 0.01) {
        current = { ...current, x2: Math.max(current.x2, next.x2) };
      } else {
        merged.push({ x1: current.x1, y1: current.y, x2: current.x2, y2: current.y });
        current = next;
      }
    }
    merged.push({ x1: current.x1, y1: current.y, x2: current.x2, y2: current.y });
  }

  return merged;
}

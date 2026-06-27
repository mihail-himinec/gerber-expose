import type { HatchSegment } from "./hatch";

/** Rapid moves between engrave lines (laser off). */
export function buildTravelSegments(engraveSegments: HatchSegment[]): HatchSegment[] {
  const travels: HatchSegment[] = [];

  for (let i = 1; i < engraveSegments.length; i += 1) {
    const prev = engraveSegments[i - 1];
    const next = engraveSegments[i];
    if (Math.hypot(prev.x2 - next.x1, prev.y2 - next.y1) < 0.0001) {
      continue;
    }
    travels.push({ x1: prev.x2, y1: prev.y2, x2: next.x1, y2: next.y1 });
  }

  return travels;
}

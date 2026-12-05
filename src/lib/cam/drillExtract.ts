import {
  IMAGE_PATH,
  IMAGE_SHAPE,
  LINE,
  type ImagePath,
  type ImageTree,
  type PathSegment,
} from "../gerber/own/plotTypes";

/** One Excellon hit in plot/Gerber coordinates (Y-up). */
export interface DrillHit {
  x: number;
  y: number;
  /** Hole / slot half-width (tool radius) in source units. */
  r: number;
  /** Slot end (G85). When set with a meaningful length, this is an oblong slot. */
  x2?: number;
  y2?: number;
}

/** True when the hit is a routed slot (G85), not a round plunge. */
export function isDrillSlot(hit: DrillHit): boolean {
  if (hit.x2 == null || hit.y2 == null) {
    return false;
  }
  const length = Math.hypot(hit.x2 - hit.x, hit.y2 - hit.y);
  return length > Math.max(hit.r * 0.15, 1e-5);
}

export function drillHitCenter(hit: DrillHit): { x: number; y: number } {
  if (isDrillSlot(hit) && hit.x2 != null && hit.y2 != null) {
    return { x: (hit.x + hit.x2) / 2, y: (hit.y + hit.y2) / 2 };
  }
  return { x: hit.x, y: hit.y };
}

function pathEndpoints(segments: PathSegment[]): {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
} | null {
  if (segments.length === 0) {
    return null;
  }
  const first = segments[0];
  const last = segments[segments.length - 1];
  if (first.type !== LINE || last.type !== LINE) {
    return null;
  }
  return {
    x1: first.start[0],
    y1: first.start[1],
    x2: last.end[0],
    y2: last.end[1],
  };
}

function hitFromPath(path: ImagePath): DrillHit | null {
  const width = path.width;
  if (!(width > 0)) {
    return null;
  }
  const ends = pathEndpoints(path.segments);
  if (!ends) {
    return null;
  }
  const r = width / 2;
  const length = Math.hypot(ends.x2 - ends.x1, ends.y2 - ends.y1);
  // Degenerate G85 (same point twice) → round hole at the midpoint.
  if (length <= Math.max(r * 0.15, 1e-5)) {
    return {
      x: (ends.x1 + ends.x2) / 2,
      y: (ends.y1 + ends.y2) / 2,
      r,
    };
  }
  return { x: ends.x1, y: ends.y1, x2: ends.x2, y2: ends.y2, r };
}

/**
 * Round hits (`IMAGE_SHAPE` circles) and oblong slots (`IMAGE_PATH` from Excellon G85).
 */
export function extractDrillHits(tree: ImageTree): DrillHit[] {
  const hits: DrillHit[] = [];

  for (const child of tree.children) {
    if (child.type === IMAGE_SHAPE) {
      const { shape } = child;
      if (shape.type === "circle" && shape.r > 0) {
        hits.push({ x: shape.cx, y: shape.cy, r: shape.r });
      }
      continue;
    }

    if (child.type === IMAGE_PATH) {
      const hit = hitFromPath(child);
      if (hit) {
        hits.push(hit);
      }
    }
  }

  return hits;
}

function hitKey(hit: DrillHit): string {
  const x2 = hit.x2 ?? hit.x;
  const y2 = hit.y2 ?? hit.y;
  return `${hit.x.toFixed(4)},${hit.y.toFixed(4)},${x2.toFixed(4)},${y2.toFixed(4)},${hit.r.toFixed(4)}`;
}

/** Collect unique hits from one or more drill plot trees (Via is often empty). */
export function extractDrillHitsFromTrees(trees: Array<ImageTree | undefined | null>): DrillHit[] {
  const seen = new Set<string>();
  const hits: DrillHit[] = [];
  for (const tree of trees) {
    if (!tree) {
      continue;
    }
    for (const hit of extractDrillHits(tree)) {
      const key = hitKey(hit);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      hits.push(hit);
    }
  }
  return hits;
}

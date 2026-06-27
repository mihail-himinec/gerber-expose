import type { BitmapMask } from "./bitmapFill";
import { dilateBinaryGrid } from "./bitmapFill";
import type { HatchSegment } from "./hatch";
import type { EngraveChain } from "./serpentine";
import { serpentineOrder } from "./serpentine";

function maskIndex(mask: BitmapMask, x: number, y: number): number {
  const px = Math.floor((x - mask.minX) * mask.pixelsPerUnit);
  const py = Math.floor((y - mask.minY) * mask.pixelsPerUnit);
  if (px < 0 || py < 0 || px >= mask.width || py >= mask.height) {
    return -1;
  }
  return py * mask.width + px;
}

function pointOnGrid(grid: Uint8Array, mask: BitmapMask, point: [number, number]): boolean {
  const index = maskIndex(mask, point[0], point[1]);
  return index >= 0 && grid[index] > 0;
}

export function segmentOnMaskGrid(
  grid: Uint8Array,
  mask: BitmapMask,
  from: [number, number],
  to: [number, number],
  samples = 6,
): boolean {
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (len < 1e-9) {
    return pointOnGrid(grid, mask, from);
  }

  const count = Math.max(samples, Math.ceil(len / Math.max(mask.pixelsPerUnit * 0.5, 1e-6)));
  for (let i = 0; i <= count; i += 1) {
    const t = i / count;
    const sample: [number, number] = [
      from[0] + (to[0] - from[0]) * t,
      from[1] + (to[1] - from[1]) * t,
    ];
    if (!pointOnGrid(grid, mask, sample)) {
      return false;
    }
  }
  return true;
}

/** Serpentine chains that only join when the walk stays on copper pixels. */
export function buildMaskSerpentineChains(
  segments: HatchSegment[],
  pitch: number,
  mask: BitmapMask,
  grid: Uint8Array,
): { chains: EngraveChain[]; travelSegments: HatchSegment[] } {
  const ordered = serpentineOrder(segments, pitch);
  if (ordered.length === 0) {
    return { chains: [], travelSegments: [] };
  }

  const chains: EngraveChain[] = [];
  const travelSegments: HatchSegment[] = [];
  let current: [number, number][] = [];
  const yTol = Math.max(pitch * 0.02, 1e-6);

  const flush = (): void => {
    if (current.length >= 2) {
      chains.push({ points: current });
    }
    current = [];
  };

  for (const segment of ordered) {
    const start: [number, number] = [segment.x1, segment.y1];
    const end: [number, number] = [segment.x2, segment.y2];

    if (current.length === 0) {
      current.push(start, end);
      continue;
    }

    const last = current[current.length - 1];
    const gap = Math.hypot(last[0] - start[0], last[1] - start[1]);

    if (gap <= yTol) {
      current.push(end);
    } else if (segmentOnMaskGrid(grid, mask, last, start)) {
      if (Math.hypot(last[0] - start[0], last[1] - start[1]) > yTol) {
        current.push(start);
      }
      current.push(end);
    } else {
      flush();
      travelSegments.push({ x1: last[0], y1: last[1], x2: start[0], y2: start[1] });
      current = [start, end];
    }
  }

  flush();
  return { chains, travelSegments };
}

function chainStart(chain: EngraveChain): [number, number] {
  return chain.points[0];
}

function chainEnd(chain: EngraveChain): [number, number] {
  return chain.points[chain.points.length - 1];
}

function reverseChain(chain: EngraveChain): EngraveChain {
  return { points: [...chain.points].reverse() };
}

function appendChain(target: EngraveChain, source: EngraveChain): void {
  if (source.points.length === 0) {
    return;
  }

  const last = target.points[target.points.length - 1];
  const first = source.points[0];
  if (Math.hypot(last[0] - first[0], last[1] - first[1]) >= 1e-6) {
    target.points.push(first);
  }

  for (let i = 1; i < source.points.length; i += 1) {
    target.points.push(source.points[i]);
  }
}

/** paint_connect using WYSIWYG mask pixels instead of polygon boundary. */
export function paintConnectMaskChains(
  chains: EngraveChain[],
  mask: BitmapMask,
  grid: Uint8Array,
  spotRadius: number,
  maxWalk?: number,
): { chains: EngraveChain[]; travelSegments: HatchSegment[] } {
  const valid = chains.filter((chain) => chain.points.length >= 2);
  if (valid.length <= 1) {
    return { chains: valid.map((chain) => ({ points: [...chain.points] })), travelSegments: [] };
  }

  const walkLimit = maxWalk ?? spotRadius * 20;
  const remaining = valid.map((chain) => ({ points: [...chain.points] }));
  const travelSegments: HatchSegment[] = [];
  const output: EngraveChain[] = [];
  let current = remaining.shift()!;

  while (remaining.length > 0) {
    const currentEnd = chainEnd(current);
    let bestIndex = 0;
    let bestReverse = false;
    let bestDistance = Infinity;

    for (let i = 0; i < remaining.length; i += 1) {
      const chain = remaining[i];
      const toStart = Math.hypot(currentEnd[0] - chainStart(chain)[0], currentEnd[1] - chainStart(chain)[1]);
      const toEnd = Math.hypot(currentEnd[0] - chainEnd(chain)[0], currentEnd[1] - chainEnd(chain)[1]);

      if (toStart <= toEnd && toStart < bestDistance) {
        bestDistance = toStart;
        bestIndex = i;
        bestReverse = false;
      } else if (toEnd < bestDistance) {
        bestDistance = toEnd;
        bestIndex = i;
        bestReverse = true;
      }
    }

    let candidate = remaining.splice(bestIndex, 1)[0];
    if (bestReverse) {
      candidate = reverseChain(candidate);
    }

    const candidateStart = chainStart(candidate);
    const canJoin =
      bestDistance <= walkLimit &&
      segmentOnMaskGrid(grid, mask, currentEnd, candidateStart);

    if (canJoin) {
      appendChain(current, candidate);
    } else {
      output.push(current);
      if (bestDistance >= 1e-6) {
        travelSegments.push({
          x1: currentEnd[0],
          y1: currentEnd[1],
          x2: candidateStart[0],
          y2: candidateStart[1],
        });
      }
      current = candidate;
    }
  }

  output.push(current);
  return { chains: output, travelSegments };
}

/** Keep segments whose midpoint lies on copper (allows endpoint bleed at corners). */
export function clipSegmentsToMaskGrid(
  segments: HatchSegment[],
  mask: BitmapMask,
  grid: Uint8Array,
): HatchSegment[] {
  return segments.filter((segment) => {
    const mx = (segment.x1 + segment.x2) / 2;
    const my = (segment.y1 + segment.y2) / 2;
    const index = maskIndex(mask, mx, my);
    return index >= 0 && grid[index] > 0;
  });
}

/** Drop engrave segments that leave the WYSIWYG copper mask (e.g. concentric on convex hull). */
export function clipChainsToMaskGrid(
  chains: EngraveChain[],
  mask: BitmapMask,
  grid: Uint8Array,
): EngraveChain[] {
  const clipped: EngraveChain[] = [];

  for (const chain of chains) {
    let current: [number, number][] = [];

    for (let i = 1; i < chain.points.length; i += 1) {
      const start = chain.points[i - 1];
      const end = chain.points[i];

      if (segmentOnMaskGrid(grid, mask, start, end)) {
        if (current.length === 0) {
          current.push(start);
        }
        current.push(end);
      } else if (current.length >= 2) {
        clipped.push({ points: current });
        current = [];
      } else {
        current = [];
      }
    }

    if (current.length >= 2) {
      clipped.push({ points: current });
    }
  }

  return clipped;
}

/** Clip to copper with spot-sized tolerance — keeps boundary contours that sit on pixel edges. */
export function clipChainsToMaskGridTolerant(
  chains: EngraveChain[],
  mask: BitmapMask,
  grid: Uint8Array,
  spotRadius: number,
): EngraveChain[] {
  const padPx = Math.max(1, Math.ceil(spotRadius * mask.pixelsPerUnit));
  const tolerant = dilateBinaryGrid(grid, mask.width, mask.height, padPx, padPx);
  const clipped = clipChainsToMaskGrid(chains, mask, tolerant);
  return clipped.length > 0 ? clipped : chains;
}

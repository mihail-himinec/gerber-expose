import type { Point } from "./extractGeometry";
import type { HatchSegment } from "./hatch";
import { segmentInsidePolygon } from "./polygonTopology";
import type { EngraveChain } from "./serpentine";

export interface PaintConnectOptions {
  spotRadius: number;
  /** Max bridge length without lifting tool. Default: 10× spot diameter (FlatCAM). */
  maxWalk?: number;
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

function distance(a: Point, b: Point): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function walkInsideBoundary(
  from: Point,
  to: Point,
  boundary: Point[],
  spotRadius: number,
): boolean {
  const len = distance(from, to);
  if (len < 1e-9) {
    return true;
  }

  const samples = Math.max(6, Math.ceil(len / Math.max(spotRadius * 0.35, 1e-6)));
  return segmentInsidePolygon(from, to, boundary, samples);
}

function appendChain(target: EngraveChain, source: EngraveChain): void {
  if (source.points.length === 0) {
    return;
  }

  const last = target.points[target.points.length - 1];
  const first = source.points[0];
  if (distance(last, first) >= 1e-6) {
    target.points.push(first);
  }

  for (let i = 1; i < source.points.length; i += 1) {
    target.points.push(source.points[i]);
  }
}

function nearestCandidate(
  from: Point,
  remaining: EngraveChain[],
): { index: number; reverse: boolean; distance: number } {
  let bestIndex = 0;
  let bestReverse = false;
  let bestDistance = Infinity;

  for (let i = 0; i < remaining.length; i += 1) {
    const chain = remaining[i];
    const start = chainStart(chain);
    const end = chainEnd(chain);
    const toStart = distance(from, start);
    const toEnd = distance(from, end);

    if (toStart <= toEnd) {
      if (toStart < bestDistance) {
        bestDistance = toStart;
        bestIndex = i;
        bestReverse = false;
      }
    } else if (toEnd < bestDistance) {
      bestDistance = toEnd;
      bestIndex = i;
      bestReverse = true;
    }
  }

  return { index: bestIndex, reverse: bestReverse, distance: bestDistance };
}

/**
 * FlatCAM paint_connect: merge path fragments inside one island when the
 * connecting walk stays within the copper boundary (laser stays on).
 */
export function paintConnectChains(
  chains: EngraveChain[],
  boundary: Point[],
  options: PaintConnectOptions,
): { chains: EngraveChain[]; travelSegments: HatchSegment[] } {
  const valid = chains.filter((chain) => chain.points.length >= 2);
  if (valid.length === 0) {
    return { chains: [], travelSegments: [] };
  }
  if (valid.length === 1 || boundary.length < 3) {
    return { chains: valid.map((chain) => ({ points: [...chain.points] })), travelSegments: [] };
  }

  const spotDiameter = Math.max(options.spotRadius * 2, 1e-6);
  const maxWalk = options.maxWalk ?? spotDiameter * 10;
  const remaining = valid.map((chain) => ({ points: [...chain.points] }));
  const travelSegments: HatchSegment[] = [];
  const output: EngraveChain[] = [];

  let current = remaining.shift()!;

  while (remaining.length > 0) {
    const currentEnd = chainEnd(current);
    const { index, reverse, distance: walkLength } = nearestCandidate(currentEnd, remaining);
    let candidate = remaining.splice(index, 1)[0];
    if (reverse) {
      candidate = reverseChain(candidate);
    }

    const candidateStart = chainStart(candidate);
    const canJoin =
      walkLength <= maxWalk &&
      walkInsideBoundary(currentEnd, candidateStart, boundary, options.spotRadius);

    if (canJoin) {
      appendChain(current, candidate);
    } else {
      output.push(current);
      if (walkLength >= 1e-6) {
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

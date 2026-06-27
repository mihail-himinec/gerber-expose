import type { Point } from "./extractGeometry";
import type { EngraveChain } from "./serpentine";
import { buildCenterlineOffsetPass } from "./traceCenterlineOffset";
import {
  chamferOffsetPoints,
  isOuterCornerForOffset,
  resampleSegment,
  splitCenterlineAtMacroLegs,
  vertexTurnCross,
} from "./traceOffsetCommon";

function trimPassTowardTarget(pass: Point[], target: Point, fromStart: boolean): Point[] {
  let bestIndex = fromStart ? 0 : pass.length - 1;
  let bestDist = Infinity;
  for (let i = 0; i < pass.length; i += 1) {
    const dist = Math.hypot(pass[i][0] - target[0], pass[i][1] - target[1]);
    if (dist < bestDist) {
      bestDist = dist;
      bestIndex = i;
    }
  }

  const trimmed = fromStart ? pass.slice(bestIndex) : pass.slice(0, bestIndex + 1);
  if (trimmed.length === 0) {
    return [target];
  }
  if (fromStart) {
    trimmed[0] = target;
  } else {
    trimmed[trimmed.length - 1] = target;
  }
  return trimmed;
}

function offsetMacroLegPass(
  segment: Point[],
  offset: number,
  arcStep: number,
  trimStart: Point | null,
  trimEnd: Point | null,
): Point[] {
  if (segment.length < 2) {
    return [];
  }

  let pass = buildCenterlineOffsetPass(segment, offset, arcStep, false);
  if (pass.length < 2) {
    return pass;
  }

  if (trimStart) {
    pass = trimPassTowardTarget(pass, trimStart, true);
  }
  if (trimEnd) {
    pass = trimPassTowardTarget(pass, trimEnd, false);
  }

  return pass;
}

function chamferOuterWedgeChain(
  prev: Point,
  vertex: Point,
  next: Point,
  offset: number,
  arcStep: number,
): EngraveChain | null {
  const cross = vertexTurnCross(prev, vertex, next);
  if (!isOuterCornerForOffset(cross, offset)) {
    return null;
  }

  const { incoming, outgoing } = chamferOffsetPoints(prev, vertex, next, offset);
  const points = resampleSegment(incoming, outgoing, arcStep);
  if (points.length < 2) {
    return null;
  }
  return { points: points.map(([x, y]) => [x, y] as [number, number]) };
}

export interface AnalyticLegsOffsetContext {
  centerline: Point[];
  width: number;
  offset: number;
  arcStep: number;
  skipVertex?: (vertex: Point) => boolean;
}

/** Macro-leg split + analytic offset per leg; outer chamfer wedge as separate chain. */
export function buildAnalyticLegOffsetChains(ctx: AnalyticLegsOffsetContext): EngraveChain[] {
  const minRunLength = Math.max(ctx.width * 3, ctx.arcStep * 8);
  const segments = splitCenterlineAtMacroLegs(ctx.centerline, minRunLength, ctx.skipVertex);

  if (segments.length === 1) {
    const pass = buildCenterlineOffsetPass(ctx.centerline, ctx.offset, ctx.arcStep, false);
    return pass.length >= 2
      ? [{ points: pass.map(([x, y]) => [x, y] as [number, number]) }]
      : [];
  }

  const chains: EngraveChain[] = [];
  for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex += 1) {
    const segment = segments[segmentIndex];
    const hasStartBoundary = segmentIndex > 0;
    const hasEndBoundary = segmentIndex < segments.length - 1;

    if (hasStartBoundary) {
      const prevSegment = segments[segmentIndex - 1];
      const vertex = segment[0];
      const prev = prevSegment[prevSegment.length - 2];
      const next = segment[1];
      const wedge = chamferOuterWedgeChain(prev, vertex, next, ctx.offset, ctx.arcStep);
      if (wedge) {
        chains.push(wedge);
      }
    }

    const trimStart =
      hasStartBoundary && segment.length >= 2
        ? chamferOffsetPoints(
            segments[segmentIndex - 1][segments[segmentIndex - 1].length - 2],
            segment[0],
            segment[1],
            ctx.offset,
          ).outgoing
        : null;

    const trimEnd =
      hasEndBoundary && segment.length >= 2
        ? chamferOffsetPoints(
            segment[segment.length - 2],
            segment[segment.length - 1],
            segments[segmentIndex + 1][1],
            ctx.offset,
          ).incoming
        : null;

    const pass = offsetMacroLegPass(segment, ctx.offset, ctx.arcStep, trimStart, trimEnd);
    if (pass.length >= 2) {
      chains.push({ points: pass.map(([x, y]) => [x, y] as [number, number]) });
    }
  }

  return chains;
}

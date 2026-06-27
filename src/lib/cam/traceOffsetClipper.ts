import { offsetCenterlinePass } from "./clipperGeom";
import type { Point } from "./extractGeometry";
import type { EngraveChain } from "./serpentine";
import {
  isChamferVertex,
  isOuterCornerForOffset,
  resampleSegment,
  vertexTurnCross,
} from "./traceOffsetCommon";

function chamferPassSeamBridges(
  pass: Point[],
  centerline: Point[],
  offset: number,
  width: number,
  spotRadius: number,
  arcStep: number,
  skipVertex?: (vertex: Point) => boolean,
): EngraveChain[] {
  if (pass.length < 2) {
    return [];
  }

  const start = pass[0];
  const end = pass[pass.length - 1];
  const seamLen = Math.hypot(end[0] - start[0], end[1] - start[1]);
  const minGap = spotRadius * 0.75;
  const maxGap = width * 0.45;
  if (seamLen < minGap || seamLen > maxGap) {
    return [];
  }

  const vtxRadius = width * 0.55;

  for (let i = 1; i < centerline.length - 1; i += 1) {
    const prev = centerline[i - 1];
    const vertex = centerline[i];
    const next = centerline[i + 1];

    if (skipVertex?.(vertex)) {
      continue;
    }
    if (!isChamferVertex(prev, vertex, next)) {
      continue;
    }

    const cross = vertexTurnCross(prev, vertex, next);
    if (!isOuterCornerForOffset(cross, offset)) {
      continue;
    }

    const startNearVtx = Math.hypot(start[0] - vertex[0], start[1] - vertex[1]) <= vtxRadius;
    const endNearVtx = Math.hypot(end[0] - vertex[0], end[1] - vertex[1]) <= vtxRadius;
    if (!startNearVtx || !endNearVtx) {
      continue;
    }

    const aStart = Math.atan2(start[1] - vertex[1], start[0] - vertex[0]);
    const aEnd = Math.atan2(end[1] - vertex[1], end[0] - vertex[0]);
    let armAngle = Math.abs(aEnd - aStart);
    if (armAngle > Math.PI) {
      armAngle = 2 * Math.PI - armAngle;
    }
    if (armAngle < 0.25 || armAngle > 2.6) {
      continue;
    }

    const inDx = vertex[0] - prev[0];
    const inDy = vertex[1] - prev[1];
    const inLen = Math.hypot(inDx, inDy);
    if (inLen < 1e-12) {
      continue;
    }
    const inDir: Point = [inDx / inLen, inDy / inLen];

    const endAlongIncoming =
      (end[0] - vertex[0]) * inDir[0] + (end[1] - vertex[1]) * inDir[1] <
      (start[0] - vertex[0]) * inDir[0] + (start[1] - vertex[1]) * inDir[1];
    const bridgeFrom = endAlongIncoming ? end : start;
    const bridgeTo = endAlongIncoming ? start : end;
    const points = resampleSegment(bridgeFrom, bridgeTo, arcStep);
    if (points.length >= 2) {
      return [{ points: points.map(([x, y]) => [x, y] as [number, number]) }];
    }
  }

  return [];
}

export interface ClipperOffsetPassContext {
  centerline: Point[];
  width: number;
  offset: number;
  spotRadius: number;
  arcStep: number;
  closed: boolean;
  skipVertex?: (vertex: Point) => boolean;
}

/** Clipper open offset + optional chamfer seam bridge chain. */
export function buildClipperSeamOffsetChains(ctx: ClipperOffsetPassContext): EngraveChain[] {
  const pass = offsetCenterlinePass(ctx.centerline, ctx.offset, ctx.closed);
  if (pass.length < 2) {
    return [];
  }

  const chains: EngraveChain[] = [
    { points: pass.map(([x, y]) => [x, y] as [number, number]) },
  ];

  if (!ctx.closed) {
    chains.push(
      ...chamferPassSeamBridges(
        pass,
        ctx.centerline,
        ctx.offset,
        ctx.width,
        ctx.spotRadius,
        ctx.arcStep,
        ctx.skipVertex,
      ),
    );
  }

  return chains;
}

import {
  bufferOpenPolyline,
  offsetCenterlinePass,
  offsetPolygons,
  polygonArea,
} from "./clipperGeom";
import type { Point } from "./extractGeometry";
import type { ExposureCamParams } from "./exposurePitch";
import { clipChainsToPolygon } from "./polygonTopology";
import type { EngraveChain } from "./serpentine";

export interface TraceFillOptions {
  margin?: number;
  /** Endpoints shared by ≥2 trace subchains — no semicircle cap (Y/T junction). */
  junctionKeys?: Set<string>;
  /** Must match tolerance used when building junctionKeys. */
  junctionTolerance?: number;
}

export function traceEndpointKey(point: Point, tolerance = 1e-4): string {
  const scale = 1 / tolerance;
  return `${Math.round(point[0] * scale)},${Math.round(point[1] * scale)}`;
}

function cumulativeLength(points: Point[], closed: boolean): number[] {
  const lengths = [0];
  for (let i = 1; i < points.length; i += 1) {
    lengths.push(
      lengths[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]),
    );
  }
  if (closed && points.length >= 2) {
    const last = points[points.length - 1];
    const first = points[0];
    lengths.push(lengths[lengths.length - 1] + Math.hypot(first[0] - last[0], first[1] - last[1]));
  }
  return lengths;
}

function interpolateAt(
  points: Point[],
  lengths: number[],
  distance: number,
  closed: boolean,
): Point {
  const total = lengths[lengths.length - 1];
  if (total <= 0) {
    return points[0];
  }

  let d = distance;
  if (closed) {
    d = ((d % total) + total) % total;
  } else {
    d = Math.min(Math.max(d, 0), total);
  }

  let segmentIndex = 0;
  while (segmentIndex + 1 < lengths.length && lengths[segmentIndex + 1] < d) {
    segmentIndex += 1;
  }

  const segStart = lengths[segmentIndex];
  const segEnd = lengths[segmentIndex + 1] ?? segStart;
  const t = segEnd > segStart ? (d - segStart) / (segEnd - segStart) : 0;

  const from = points[Math.min(segmentIndex, points.length - 1)];
  const to =
    closed && segmentIndex >= points.length - 1
      ? points[0]
      : points[Math.min(segmentIndex + 1, points.length - 1)];

  return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
}

function resampleCenterline(points: Point[], spacing: number, closed: boolean): Point[] {
  if (points.length < 2) {
    return points;
  }

  const lengths = cumulativeLength(points, closed);
  const total = lengths[lengths.length - 1];
  if (total <= spacing * 0.5) {
    return [...points];
  }

  const samples: Point[] = [];
  for (let d = 0; d <= total + spacing * 0.25; d += spacing) {
    samples.push(interpolateAt(points, lengths, d, closed));
  }

  if (!closed) {
    const last = points[points.length - 1];
    const prev = samples[samples.length - 1];
    if (Math.hypot(last[0] - prev[0], last[1] - prev[1]) > spacing * 0.15) {
      samples.push(last);
    }
  }

  return samples;
}

/** Semicircle cap at a dead-end trace tip (not a Y/T junction). */
function strokeEndCap(
  endpoint: Point,
  tangent: Point,
  halfInset: number,
  arcStep: number,
  forward: boolean,
): Point[] {
  const len = Math.hypot(tangent[0], tangent[1]);
  if (len < 1e-12 || halfInset <= 0) {
    return [];
  }

  const tx = tangent[0] / len;
  const ty = tangent[1] / len;
  const nx = -ty;
  const ny = tx;
  const bulge = forward ? 1 : -1;
  const angleRight = Math.atan2(ny, nx);
  const sweepPositive = Math.PI;
  const sweepNegative = -Math.PI;

  const midPositiveAngle = angleRight + sweepPositive / 2;
  const midPositiveBulge =
    Math.cos(midPositiveAngle) * tx + Math.sin(midPositiveAngle) * ty;
  const sweep = midPositiveBulge * bulge > 0 ? sweepPositive : sweepNegative;

  const steps = Math.max(4, Math.ceil((Math.PI * halfInset) / Math.max(arcStep, 1e-6)));
  const points: Point[] = [];
  for (let step = 0; step <= steps; step += 1) {
    const angle = angleRight + (sweep * step) / steps;
    points.push([
      endpoint[0] + Math.cos(angle) * halfInset,
      endpoint[1] + Math.sin(angle) * halfInset,
    ]);
  }
  return points;
}

function traceEndCaps(
  centerline: Point[],
  halfInset: number,
  arcStep: number,
  junctionKeys?: Set<string>,
  junctionTolerance = 1e-4,
): EngraveChain[] {
  const n = centerline.length;
  if (n < 2 || halfInset <= 0) {
    return [];
  }

  const outgoingStart: Point = [
    centerline[1][0] - centerline[0][0],
    centerline[1][1] - centerline[0][1],
  ];
  const incomingEnd: Point = [
    centerline[n - 1][0] - centerline[n - 2][0],
    centerline[n - 1][1] - centerline[n - 2][1],
  ];

  const caps: EngraveChain[] = [];
  const startIsJunction = junctionKeys?.has(traceEndpointKey(centerline[0], junctionTolerance));
  const endIsJunction = junctionKeys?.has(
    traceEndpointKey(centerline[n - 1], junctionTolerance),
  );

  if (!startIsJunction) {
    const startCap = strokeEndCap(centerline[0], outgoingStart, halfInset, arcStep, false);
    if (startCap.length >= 2) {
      caps.push({ points: startCap.map(([x, y]) => [x, y] as [number, number]) });
    }
  }

  if (!endIsJunction) {
    const endCap = strokeEndCap(centerline[n - 1], incomingEnd, halfInset, arcStep, true);
    if (endCap.length >= 2) {
      caps.push({ points: endCap.map(([x, y]) => [x, y] as [number, number]) });
    }
  }

  return caps;
}

/** 45° Gerber chamfer: horizontal/diagonal kinks where Clipper offset leaves an outer wedge. */
function isChamferVertex(prev: Point, vertex: Point, next: Point): boolean {
  const inDx = vertex[0] - prev[0];
  const inDy = vertex[1] - prev[1];
  const outDx = next[0] - vertex[0];
  const outDy = next[1] - vertex[1];
  const inLen = Math.hypot(inDx, inDy);
  const outLen = Math.hypot(outDx, outDy);
  if (inLen < 1e-12 || outLen < 1e-12) {
    return false;
  }

  const dot = Math.max(
    -1,
    Math.min(1, (inDx / inLen) * (outDx / outLen) + (inDy / inLen) * (outDy / outLen)),
  );
  const angle = Math.acos(dot);
  const chamfer = Math.PI / 4;
  return Math.abs(angle - chamfer) < 0.15 || Math.abs(angle - (3 * chamfer)) < 0.15;
}

function vertexTurnCross(prev: Point, vertex: Point, next: Point): number {
  const ax = vertex[0] - prev[0];
  const ay = vertex[1] - prev[1];
  const bx = next[0] - vertex[0];
  const by = next[1] - vertex[1];
  return ax * by - ay * bx;
}

function isOuterCornerForOffset(cross: number, offset: number): boolean {
  return offset > 0 ? cross < 0 : cross > 0;
}

function resampleSegment(a: Point, b: Point, step: number): Point[] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 1e-9) {
    return [a];
  }

  const steps = Math.max(2, Math.ceil(len / Math.max(step, 1e-6)));
  const points: Point[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    points.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return points;
}

/** Clipper open offset can start/end on opposite arms of a 45° chamfer — bridge the outer wedge. */
function chamferPassSeamBridges(
  pass: Point[],
  centerline: Point[],
  offset: number,
  width: number,
  spotRadius: number,
  arcStep: number,
  junctionKeys?: Set<string>,
  junctionTolerance = 1e-4,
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

    if (junctionKeys?.has(traceEndpointKey(vertex, junctionTolerance))) {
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

function contourOffsets(halfInset: number, pitch: number): number[] {
  if (halfInset <= pitch * 0.05) {
    return [0];
  }

  const offsets: number[] = [];
  let offset = -halfInset;
  while (offset <= halfInset + pitch * 1e-9) {
    offsets.push(Math.round(offset * 1e9) / 1e9);
    offset += pitch;
  }

  const last = offsets[offsets.length - 1];
  if (halfInset - last > pitch * 0.25) {
    offsets.push(Math.round(halfInset * 1e9) / 1e9);
  }

  return offsets;
}

function buildCorridor(centerline: Point[], width: number, closed: boolean): Point[] | null {
  const loop = closed ? [...centerline, centerline[0]] : centerline;
  const corridors = bufferOpenPolyline(loop, Math.max(width / 2, 0.005));
  if (corridors.length === 0) {
    return null;
  }
  return corridors.reduce((best, candidate) =>
    candidate.length > best.length ? candidate : best,
  );
}

export interface TraceJunctionInfo {
  point: Point;
  maxWidth: number;
}

export function junctionToleranceFromPitch(pitch: number): number {
  return Math.max(pitch * 0.45, 5e-5);
}

export function buildTraceJunctionInfo(
  elements: { kind: string; centerline?: Point[]; width?: number }[],
  tolerance = 1e-4,
): Map<string, TraceJunctionInfo> {
  const endpointCounts = new Map<string, number>();
  const interiorCounts = new Map<string, number>();
  const info = new Map<string, TraceJunctionInfo>();

  for (const element of elements) {
    if (element.kind !== "trace" || !element.centerline || element.width == null) {
      continue;
    }
    const { centerline, width } = element;
    if (centerline.length < 2) {
      continue;
    }

    for (const point of [centerline[0], centerline[centerline.length - 1]]) {
      const key = traceEndpointKey(point, tolerance);
      endpointCounts.set(key, (endpointCounts.get(key) ?? 0) + 1);
      const prev = info.get(key);
      if (!prev || width > prev.maxWidth) {
        info.set(key, { point, maxWidth: width });
      }
    }

    for (let i = 1; i < centerline.length - 1; i += 1) {
      const key = traceEndpointKey(centerline[i], tolerance);
      interiorCounts.set(key, (interiorCounts.get(key) ?? 0) + 1);
      const prev = info.get(key);
      if (!prev || width > prev.maxWidth) {
        info.set(key, { point: centerline[i], maxWidth: width });
      }
    }
  }

  const junctions = new Map<string, TraceJunctionInfo>();
  const keys = new Set([...endpointCounts.keys(), ...interiorCounts.keys()]);
  for (const key of keys) {
    const endpoints = endpointCounts.get(key) ?? 0;
    const interior = interiorCounts.get(key) ?? 0;
    const isJunction = endpoints >= 3 || (endpoints >= 1 && interior >= 1);
    if (!isJunction) {
      continue;
    }
    const junction = info.get(key);
    if (junction) {
      junctions.set(key, junction);
    }
  }
  return junctions;
}

/** Slightly inflate corridor so round-join arcs grazing the edge are not clipped away. */
function corridorClipPolygon(corridor: Point[], margin: number): Point[] {
  if (margin <= 0 || corridor.length < 3) {
    return corridor;
  }

  const inflated = offsetPolygons([corridor], margin);
  if (inflated.length === 0) {
    return corridor;
  }

  return inflated.reduce((best, candidate) =>
    polygonArea(candidate) > polygonArea(best) ? candidate : best,
  );
}

/**
 * Trace fill: parallel Clipper offsets inside the Gerber stroke corridor.
 * Round joins at bends; semicircle caps at dead ends; junction hubs filled separately.
 */
export function generateTraceFill(
  centerline: Point[],
  width: number,
  params: ExposureCamParams,
  closed: boolean,
  options: TraceFillOptions = {},
): EngraveChain[] {
  if (centerline.length < 2 || width <= 0) {
    return [];
  }

  const pitch = Math.max(params.rowStep, 1e-6);
  const spotRadius = Math.max(params.spotRadius, pitch * 0.25);
  const spotDiameter = spotRadius * 2;
  const sampleStep = Math.min(pitch, Math.max(width / 4, pitch * 0.5));
  const arcStep = Math.min(pitch * 0.35, spotRadius * 0.45);

  const corridor = buildCorridor(centerline, width, closed);
  if (!corridor) {
    return [];
  }

  const clipMargin = Math.max(spotRadius * 0.4, pitch * 0.12);
  const clipPolygon = corridorClipPolygon(corridor, clipMargin);

  if (width <= spotDiameter * 1.8) {
    const samples = resampleCenterline(centerline, sampleStep, closed);
    if (samples.length < 2) {
      return [];
    }
    return clipChainsToPolygon(
      [{ points: samples.map(([x, y]) => [x, y] as [number, number]) }],
      clipPolygon,
    );
  }

  const halfInset = Math.max(width / 2 - spotRadius, pitch * 0.05);
  const offsets = contourOffsets(halfInset, pitch);
  const passChains: EngraveChain[] = [];
  for (const offset of offsets) {
    const pass = offsetCenterlinePass(centerline, offset, closed);
    if (pass.length < 2) {
      continue;
    }
    passChains.push({
      points: pass.map(([x, y]) => [x, y] as [number, number]),
    });
    if (!closed) {
      passChains.push(
        ...chamferPassSeamBridges(
          pass,
          centerline,
          offset,
          width,
          spotRadius,
          arcStep,
          options.junctionKeys,
          options.junctionTolerance,
        ),
      );
    }
  }

  if (!closed) {
    passChains.push(
      ...traceEndCaps(
        centerline,
        halfInset,
        arcStep,
        options.junctionKeys,
        options.junctionTolerance,
      ),
    );
  }

  return clipChainsToPolygon(passChains, clipPolygon);
}

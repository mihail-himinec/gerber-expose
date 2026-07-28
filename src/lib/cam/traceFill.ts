import {
  bufferOpenPolyline,
  offsetPolygons,
  polygonArea,
} from "./clipperGeom";
import type { TraceOffsetStrategy } from "./traceOffsetStrategy";
import { buildTraceOffsetPassChains } from "./traceOffsetPass";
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
  /** Parallel pass generation strategy for wide traces. */
  traceOffsetStrategy?: TraceOffsetStrategy;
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

export function buildTraceCorridor(centerline: Point[], width: number, closed: boolean): Point[] | null {
  const loop = closed ? [...centerline, centerline[0]] : centerline;
  const corridors = bufferOpenPolyline(loop, Math.max(width / 2, 0.005));
  if (corridors.length === 0) {
    return null;
  }
  return corridors.reduce((best, candidate) =>
    candidate.length > best.length ? candidate : best,
  );
}

/**
 * Full stroke footprint — outer boundary AND the interior void of ring-shaped
 * closed strokes (O/P/e letters, annular marks). buildTraceCorridor keeps only
 * the longest contour and would fill the counter solid.
 */
export function buildTraceCorridorContours(
  centerline: Point[],
  width: number,
  closed: boolean,
): Point[][] {
  const loop = closed ? [...centerline, centerline[0]] : centerline;
  return bufferOpenPolyline(loop, Math.max(width / 2, 0.005)).filter(
    (contour) => contour.length >= 3,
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
 * Offset pass strategy is selectable via {@link TraceFillOptions.traceOffsetStrategy}.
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

  const corridor = buildTraceCorridor(centerline, width, closed);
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
  const junctionTolerance = options.junctionTolerance ?? junctionToleranceFromPitch(pitch);
  const skipVertex = (vertex: Point): boolean =>
    options.junctionKeys?.has(traceEndpointKey(vertex, junctionTolerance)) ?? false;

  const passChains: EngraveChain[] = [];
  for (const offset of offsets) {
    passChains.push(
      ...buildTraceOffsetPassChains(options.traceOffsetStrategy, {
        centerline,
        width,
        offset,
        arcStep,
        spotRadius,
        closed,
        skipVertex,
      }),
    );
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

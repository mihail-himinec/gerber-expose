import { bufferOpenPolyline } from "./clipperGeom";
import type { Point } from "./extractGeometry";
import type { ExposureCamParams } from "./exposurePitch";
import { clipChainsToPolygon } from "./polygonTopology";
import type { EngraveChain } from "./serpentine";

export interface TraceFillOptions {
  margin?: number;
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

function turningAngleDeg(p0: Point, p1: Point, p2: Point): number {
  const v1x = p1[0] - p0[0];
  const v1y = p1[1] - p0[1];
  const v2x = p2[0] - p1[0];
  const v2y = p2[1] - p1[1];
  const l1 = Math.hypot(v1x, v1y);
  const l2 = Math.hypot(v2x, v2y);
  if (l1 < 1e-12 || l2 < 1e-12) {
    return 0;
  }
  const dot = (v1x * v2x + v1y * v2y) / (l1 * l2);
  return (Math.acos(Math.min(1, Math.max(-1, dot))) * 180) / Math.PI;
}

function splitAtSharpCorners(centerline: Point[], minAngleDeg: number): Point[][] {
  if (centerline.length < 3) {
    return [centerline];
  }

  const parts: Point[][] = [];
  let current: Point[] = [centerline[0]];

  for (let i = 1; i < centerline.length - 1; i += 1) {
    current.push(centerline[i]);
    const angle = turningAngleDeg(centerline[i - 1], centerline[i], centerline[i + 1]);
    if (angle >= minAngleDeg) {
      parts.push(current);
      current = [centerline[i]];
    }
  }

  current.push(centerline[centerline.length - 1]);
  parts.push(current);

  return parts.filter((part) => part.length >= 2);
}

function parallelSegment(p0: Point, p1: Point, offset: number): [Point, Point] {
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-12) {
    return [p0, p1];
  }
  const nx = (-dy / len) * offset;
  const ny = (dx / len) * offset;
  return [
    [p0[0] + nx, p0[1] + ny],
    [p1[0] + nx, p1[1] + ny],
  ];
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

function fillSegmentParts(parts: Point[][], offsets: number[]): EngraveChain[] {
  const chains: EngraveChain[] = [];

  for (const offset of offsets) {
    for (const part of parts) {
      for (let i = 0; i < part.length - 1; i += 1) {
        const [a, b] = parallelSegment(part[i], part[i + 1], offset);
        chains.push({
          points: [
            [a[0], a[1]],
            [b[0], b[1]],
          ],
        });
      }
    }
  }

  return chains;
}

/**
 * Trace fill: parallel passes inside the Gerber stroke corridor (per subchain).
 * Narrow traces → single centerline; wide → inset parallels clipped to corridor.
 */
export function generateTraceFill(
  centerline: Point[],
  width: number,
  params: ExposureCamParams,
  closed: boolean,
  _options: TraceFillOptions = {},
): EngraveChain[] {
  if (centerline.length < 2 || width <= 0) {
    return [];
  }

  const pitch = Math.max(params.rowStep, 1e-6);
  const spotRadius = Math.max(params.spotRadius, pitch * 0.25);
  const spotDiameter = spotRadius * 2;
  const sampleStep = Math.min(pitch, Math.max(width / 4, pitch * 0.5));

  const corridor = buildCorridor(centerline, width, closed);
  if (!corridor) {
    return [];
  }

  if (width <= spotDiameter * 1.8) {
    const samples = resampleCenterline(centerline, sampleStep, closed);
    if (samples.length < 2) {
      return [];
    }
    return clipChainsToPolygon(
      [{ points: samples.map(([x, y]) => [x, y] as [number, number]) }],
      corridor,
    );
  }

  const halfInset = Math.max(width / 2 - spotRadius, pitch * 0.05);
  const parts = splitAtSharpCorners(centerline, 28);
  const rawChains = fillSegmentParts(parts, contourOffsets(halfInset, pitch));
  return clipChainsToPolygon(rawChains, corridor);
}

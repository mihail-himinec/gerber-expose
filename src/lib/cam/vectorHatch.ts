import type { Point } from "./extractGeometry";
import type { HatchSegment } from "./hatch";
import type { EngraveChain } from "./serpentine";

export interface VectorHatchOptions {
  pitch: number;
  angleDeg?: number;
  endpointBleed?: number;
  /** Merge threshold for near-coincident scanline hits (EasyTrace XOR dedup). */
  mergeThreshold?: number;
}

interface Edge {
  rx1: number;
  ry1: number;
  rx2: number;
  ry2: number;
  yMin: number;
  yMax: number;
}

/** Rotated scanline hatch with zig-zag ordering — adapted from EasyTrace5000 HatchGenerator. */
export function generateVectorHatch(
  polygon: Point[],
  options: VectorHatchOptions,
): HatchSegment[] {
  if (polygon.length < 3) {
    return [];
  }

  const pitch = Math.max(options.pitch, 1e-6);
  const angleDeg = options.angleDeg ?? 0;
  const bleed = options.endpointBleed ?? 0;
  const mergeThreshold = options.mergeThreshold ?? pitch * 0.04;
  const angleRad = (angleDeg * Math.PI) / 180;
  const center = polygonCentroid(polygon);

  const { edges, minY, maxY } = collectRotatedEdges(polygon, -angleRad, center);
  if (edges.length === 0 || !Number.isFinite(minY) || !Number.isFinite(maxY)) {
    return [];
  }

  const scanlines = scanAndPair(edges, minY, maxY, pitch, mergeThreshold);
  if (scanlines.length === 0) {
    return [];
  }

  const zigzag = applyZigZag(scanlines);
  return rotateSegmentsBack(zigzag, angleRad, center, bleed);
}

/** Segments already in zig-zag visit order → one continuous chain per island (лазер ON между строками). */
export function zigZagSegmentsToChains(segments: HatchSegment[]): {
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
} {
  if (segments.length === 0) {
    return { chains: [], travelSegments: [] };
  }

  const points: [number, number][] = [[segments[0].x1, segments[0].y1], [segments[0].x2, segments[0].y2]];

  for (let i = 1; i < segments.length; i += 1) {
    const seg = segments[i];
    const start: [number, number] = [seg.x1, seg.y1];
    const end: [number, number] = [seg.x2, seg.y2];
    const last = points[points.length - 1];

    if (Math.hypot(last[0] - start[0], last[1] - start[1]) > 1e-6) {
      points.push(start);
    }
    points.push(end);
  }

  return { chains: [{ points }], travelSegments: [] };
}

function polygonCentroid(polygon: Point[]): Point {
  let sx = 0;
  let sy = 0;
  for (const [x, y] of polygon) {
    sx += x;
    sy += y;
  }
  return [sx / polygon.length, sy / polygon.length];
}

function rotatePoint(point: Point, angleRad: number, center: Point): Point {
  const dx = point[0] - center[0];
  const dy = point[1] - center[1];
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  return [center[0] + dx * cos - dy * sin, center[1] + dx * sin + dy * cos];
}

function collectRotatedEdges(polygon: Point[], angleRad: number, center: Point): {
  edges: Edge[];
  minY: number;
  maxY: number;
} {
  const edges: Edge[] = [];
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < polygon.length; i += 1) {
    const p1 = rotatePoint(polygon[i], angleRad, center);
    const p2 = rotatePoint(polygon[(i + 1) % polygon.length], angleRad, center);
    const [rx1, ry1] = p1;
    const [rx2, ry2] = p2;

    if (Math.abs(ry1 - ry2) < 1e-12) {
      continue;
    }

    const yMin = Math.min(ry1, ry2);
    const yMax = Math.max(ry1, ry2);
    edges.push({ rx1, ry1, rx2, ry2, yMin, yMax });
    minY = Math.min(minY, yMin);
    maxY = Math.max(maxY, yMax);
  }

  return { edges, minY, maxY };
}

function scanAndPair(
  edges: Edge[],
  minY: number,
  maxY: number,
  spacing: number,
  mergeThreshold: number,
): { x1: number; x2: number; y: number }[][] {
  const scanlines: { x1: number; x2: number; y: number }[][] = [];
  const startY = Math.ceil(minY / spacing) * spacing;

  for (let y = startY; y < maxY; y += spacing) {
    const intersections: number[] = [];

    for (const edge of edges) {
      if (y < edge.yMin || y >= edge.yMax) {
        continue;
      }
      const x = edge.rx1 + ((y - edge.ry1) * (edge.rx2 - edge.rx1)) / (edge.ry2 - edge.ry1);
      intersections.push(x);
    }

    if (intersections.length < 2) {
      continue;
    }

    intersections.sort((a, b) => a - b);

    const deduped: number[] = [];
    for (const x of intersections) {
      if (deduped.length > 0 && Math.abs(x - deduped[deduped.length - 1]) < mergeThreshold) {
        deduped.pop();
      } else {
        deduped.push(x);
      }
    }

    if (deduped.length < 2) {
      continue;
    }

    const pairs: { x1: number; x2: number; y: number }[] = [];
    for (let i = 0; i + 1 < deduped.length; i += 2) {
      pairs.push({ x1: deduped[i], x2: deduped[i + 1], y });
    }

    if (pairs.length > 0) {
      scanlines.push(pairs);
    }
  }

  return scanlines;
}

function applyZigZag(
  scanlines: { x1: number; x2: number; y: number }[][],
): { x1: number; y1: number; x2: number; y2: number }[] {
  const lines: { x1: number; y1: number; x2: number; y2: number }[] = [];

  for (let row = 0; row < scanlines.length; row += 1) {
    const pairs = scanlines[row];
    const reverse = row % 2 === 1;

    if (reverse) {
      for (let j = pairs.length - 1; j >= 0; j -= 1) {
        lines.push({ x1: pairs[j].x2, y1: pairs[j].y, x2: pairs[j].x1, y2: pairs[j].y });
      }
    } else {
      for (const pair of pairs) {
        lines.push({ x1: pair.x1, y1: pair.y, x2: pair.x2, y2: pair.y });
      }
    }
  }

  return lines;
}

function rotateSegmentsBack(
  lines: { x1: number; y1: number; x2: number; y2: number }[],
  angleRad: number,
  center: Point,
  bleed: number,
): HatchSegment[] {
  const segments: HatchSegment[] = [];

  for (const line of lines) {
    const [wx1, wy1] = rotatePoint([line.x1, line.y1], angleRad, center);
    const [wx2, wy2] = rotatePoint([line.x2, line.y2], angleRad, center);
    const len = Math.hypot(wx2 - wx1, wy2 - wy1);
    if (len < 1e-9) {
      continue;
    }

    const ux = (wx2 - wx1) / len;
    const uy = (wy2 - wy1) / len;
    segments.push({
      x1: wx1 - ux * bleed,
      y1: wy1 - uy * bleed,
      x2: wx2 + ux * bleed,
      y2: wy2 + uy * bleed,
    });
  }

  return segments;
}

/** EasyTrace multi-pass: angles spaced by 180°/passes (2 passes → 0° + 90°). */
export function generateVectorHatchMultiPass(
  polygon: Point[],
  options: VectorHatchOptions & { hatchPasses?: number },
): HatchSegment[] {
  const passCount = Math.max(1, Math.min(options.hatchPasses ?? 1, 4));
  const baseAngle = options.angleDeg ?? 0;
  const angleStep = 180 / passCount;
  const segments: HatchSegment[] = [];

  for (let pass = 0; pass < passCount; pass += 1) {
    segments.push(
      ...generateVectorHatch(polygon, {
        ...options,
        angleDeg: baseAngle + angleStep * pass,
      }),
    );
  }

  return segments;
}

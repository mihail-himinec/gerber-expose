import { unionPolygons } from "./clipperGeom";
import type { Point } from "./extractGeometry";

export { unionPolygons };

export interface HatchSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface HatchOptions {
  linePitch: number;
  margin: number;
  union?: boolean;
}

export function generateHatch(
  polygons: Point[][],
  bbox: { minX: number; minY: number; maxX: number; maxY: number },
  options: HatchOptions,
): HatchSegment[] {
  const pitch = Math.max(options.linePitch, 0.01);
  const margin = options.margin;
  const useUnion = options.union !== false;
  const sources = useUnion ? unionPolygons(polygons) : polygons.filter((poly) => poly.length >= 3);

  if (sources.length === 0) {
    return [];
  }

  const segments: HatchSegment[] = [];

  if (useUnion) {
    segments.push(...generateHatchForShapes(sources, bbox, pitch, margin));
    return segments;
  }

  for (const polygon of sources) {
    const polyBbox = boundingBoxForPolygon(polygon);
    segments.push(...generateHatchForShapes([polygon], polyBbox, pitch, margin));
  }

  return segments;
}

function generateHatchForShapes(
  shapes: Point[][],
  bbox: { minX: number; minY: number; maxX: number; maxY: number },
  pitch: number,
  margin: number,
): HatchSegment[] {
  if (shapes.length === 0) {
    return [];
  }

  const minY = bbox.minY - margin;
  const maxY = bbox.maxY + margin;
  const segments: HatchSegment[] = [];

  for (let y = minY; y <= maxY; y += pitch) {
    const intervals = scanLineIntervals(shapes, y);
    const minLength = Math.max(pitch * 0.08, 1e-6);
    for (const [x1, x2] of intervals) {
      if (x2 - x1 >= minLength) {
        segments.push({ x1, y1: y, x2, y2: y });
      }
    }
  }

  return segments;
}

function boundingBoxForPolygon(polygon: Point[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const [x, y] of polygon) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }

  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }

  return { minX, minY, maxX, maxY };
}

export function scanLineIntervals(polygons: Point[][], y: number): [number, number][] {
  const intervals: [number, number][] = [];

  for (const poly of polygons) {
    if (poly.length < 3) {
      continue;
    }

    const xs: number[] = [];
    for (let i = 0; i < poly.length; i += 1) {
      const [x1, y1] = poly[i];
      const [x2, y2] = poly[(i + 1) % poly.length];

      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        const t = (y - y1) / (y2 - y1);
        xs.push(x1 + t * (x2 - x1));
      }
    }

    xs.sort((a, b) => a - b);

    for (let i = 0; i + 1 < xs.length; i += 2) {
      if (xs[i + 1] - xs[i] >= 1e-6) {
        intervals.push([xs[i], xs[i + 1]]);
      }
    }
  }

  return intervals;
}


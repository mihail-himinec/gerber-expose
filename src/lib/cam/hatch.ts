import type { Point } from "./extractGeometry";

export interface HatchSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface HatchOptions {
  linePitch: number;
  margin: number;
  /** Letter counters (O, a…) — even-odd across contours. */
  evenOddCompound?: boolean;
  /** Trace junctions (+, Y…) — union overlapping scanline intervals, no even-odd. */
  mergeIntervals?: boolean;
}

/** Scanline hatch for one Gerber graphic (may contain multiple contours / letter counters). */
export function generateHatch(
  polygons: Point[][],
  _bbox: { minX: number; minY: number; maxX: number; maxY: number },
  options: HatchOptions,
): HatchSegment[] {
  const pitch = Math.max(options.linePitch, 1e-6);
  const margin = options.margin;
  const sources = polygons.filter((polygon) => polygon.length >= 3);

  if (sources.length === 0) {
    return [];
  }

  const bbox = boundingBoxForPolygons(sources);
  const evenOddCompound = options.evenOddCompound === true;
  const mergeIntervals = options.mergeIntervals === true;
  return generateHatchForShapes(sources, bbox, pitch, margin, evenOddCompound, mergeIntervals);
}

function generateHatchForShapes(
  shapes: Point[][],
  bbox: { minX: number; minY: number; maxX: number; maxY: number },
  pitch: number,
  margin: number,
  evenOddCompound: boolean,
  mergeIntervals: boolean,
): HatchSegment[] {
  if (shapes.length === 0) {
    return [];
  }

  const minY = bbox.minY - margin;
  const maxY = bbox.maxY + margin;
  const segments: HatchSegment[] = [];

  for (let y = minY; y <= maxY; y += pitch) {
    const intervals = scanLineIntervals(shapes, y, evenOddCompound, mergeIntervals);
    const minLength = Math.max(pitch * 0.08, 1e-6);
    for (const [x1, x2] of intervals) {
      if (x2 - x1 >= minLength) {
        segments.push({ x1, y1: y, x2, y2: y });
      }
    }
  }

  return segments;
}

function boundingBoxForPolygons(polygons: Point[][]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const polygon of polygons) {
    for (const [x, y] of polygon) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }

  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }

  return { minX, minY, maxX, maxY };
}

function pointInsideCompoundEvenOdd(point: Point, polygons: Point[][]): boolean {
  const [x, y] = point;
  let crossings = 0;

  for (const poly of polygons) {
    if (poly.length < 3) {
      continue;
    }

    for (let i = 0; i < poly.length; i += 1) {
      const [x1, y1] = poly[i];
      const [x2, y2] = poly[(i + 1) % poly.length];

      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        const t = (y - y1) / (y2 - y1);
        const xCross = x1 + t * (x2 - x1);
        if (xCross > x) {
          crossings += 1;
        }
      }
    }
  }

  return crossings % 2 === 1;
}

function scanLineIntervalsForPolygon(polygon: Point[], y: number): [number, number][] {
  if (polygon.length < 3) {
    return [];
  }

  const xs: number[] = [];
  for (let i = 0; i < polygon.length; i += 1) {
    const [x1, y1] = polygon[i];
    const [x2, y2] = polygon[(i + 1) % polygon.length];

    if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
      const t = (y - y1) / (y2 - y1);
      xs.push(x1 + t * (x2 - x1));
    }
  }

  xs.sort((a, b) => a - b);

  const intervals: [number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) {
    if (xs[i + 1] - xs[i] >= 1e-6) {
      intervals.push([xs[i], xs[i + 1]]);
    }
  }

  return intervals;
}

function mergeScanLineIntervals(intervals: [number, number][]): [number, number][] {
  if (intervals.length <= 1) {
    return intervals;
  }

  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [sorted[0]];

  for (let i = 1; i < sorted.length; i += 1) {
    const last = merged[merged.length - 1];
    const [x1, x2] = sorted[i];
    if (x1 <= last[1] + 1e-6) {
      last[1] = Math.max(last[1], x2);
    } else {
      merged.push([x1, x2]);
    }
  }

  return merged;
}

/** Scanline fill intervals. Multi-contour: per-polygon pairs, merge, or even-odd compound. */
export function scanLineIntervals(
  polygons: Point[][],
  y: number,
  evenOddCompound = false,
  mergeOverlapping = false,
): [number, number][] {
  const sources = polygons.filter((poly) => poly.length >= 3);
  if (sources.length === 0) {
    return [];
  }

  if (sources.length === 1 || (!evenOddCompound && !mergeOverlapping)) {
    const intervals: [number, number][] = [];
    for (const poly of sources) {
      intervals.push(...scanLineIntervalsForPolygon(poly, y));
    }
    return intervals;
  }

  if (!evenOddCompound && mergeOverlapping) {
    const intervals: [number, number][] = [];
    for (const poly of sources) {
      intervals.push(...scanLineIntervalsForPolygon(poly, y));
    }
    return mergeScanLineIntervals(intervals);
  }

  const xs: number[] = [];
  for (const poly of sources) {
    for (let i = 0; i < poly.length; i += 1) {
      const [x1, y1] = poly[i];
      const [x2, y2] = poly[(i + 1) % poly.length];

      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        const t = (y - y1) / (y2 - y1);
        xs.push(x1 + t * (x2 - x1));
      }
    }
  }

  if (xs.length < 2) {
    return [];
  }

  xs.sort((a, b) => a - b);

  const intervals: [number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i += 1) {
    const x1 = xs[i];
    const x2 = xs[i + 1];
    if (x2 - x1 < 1e-6) {
      continue;
    }
    const midX = (x1 + x2) / 2;
    if (pointInsideCompoundEvenOdd([midX, y], sources)) {
      intervals.push([x1, x2]);
    }
  }

  return intervals;
}


import type { Point } from "./extractGeometry";
import type { EngraveChain } from "./serpentine";

/** Ray-cast point-in-polygon (even-odd). Works in plot or SVG coords. */
export function pointInsidePolygon(point: Point, polygon: Point[]): boolean {
  const [x, y] = point;
  let inside = false;

  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    const intersects = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersects) {
      inside = !inside;
    }
  }

  return inside;
}

/** True when every sample along the segment lies inside the polygon. */
export function segmentInsidePolygon(
  from: Point,
  to: Point,
  polygon: Point[],
  samples = 6,
): boolean {
  if (polygon.length < 3) {
    return false;
  }

  for (let i = 0; i <= samples; i += 1) {
    const t = i / samples;
    const sample: Point = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
    if (!pointInsidePolygon(sample, polygon)) {
      return false;
    }
  }

  return true;
}

/** Keep only offset loops whose centroid lies inside the source copper polygon. */
export function filterPathsInsidePolygon(paths: Point[][], parent: Point[]): Point[][] {
  if (parent.length < 3) {
    return paths;
  }

  return paths.filter((path) => {
    if (path.length < 3) {
      return false;
    }
    let sx = 0;
    let sy = 0;
    for (const [x, y] of path) {
      sx += x;
      sy += y;
    }
    const n = path.length;
    return pointInsidePolygon([sx / n, sy / n], parent);
  });
}

/** Drop toolpath segments that leave the copper polygon (fixes offset loops in voids). */
export function clipChainsToPolygon(
  chains: EngraveChain[],
  polygon: Point[],
): EngraveChain[] {
  if (polygon.length < 3) {
    return chains;
  }

  const clipped: EngraveChain[] = [];

  for (const chain of chains) {
    let current: Point[] = [];

    for (let i = 1; i < chain.points.length; i += 1) {
      const start = chain.points[i - 1];
      const end = chain.points[i];

      if (segmentInsidePolygon(start, end, polygon, 8)) {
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

function cross(ax: number, ay: number, bx: number, by: number): number {
  return ax * by - ay * bx;
}

/** Region has reflex (concave) vertices — concentric/serpentine may bridge voids. */
export function hasConcaveVertices(polygon: Point[]): boolean {
  if (polygon.length < 4) {
    return false;
  }

  const n = polygon.length;
  let sign = 0;

  for (let i = 0; i < n; i += 1) {
    const [x0, y0] = polygon[i];
    const [x1, y1] = polygon[(i + 1) % n];
    const [x2, y2] = polygon[(i + 2) % n];
    const ax = x1 - x0;
    const ay = y1 - y0;
    const bx = x2 - x1;
    const by = y2 - y1;
    const c = cross(ax, ay, bx, by);
    if (Math.abs(c) < 1e-12) {
      continue;
    }
    if (sign === 0) {
      sign = Math.sign(c);
    } else if (Math.sign(c) !== sign) {
      return true;
    }
  }

  return false;
}

/** Max disjoint intervals on any horizontal scanline — multi-lobe indicator. */
export function maxScanlineIntervalCount(polygon: Point[], rowStep: number): number {
  if (polygon.length < 3) {
    return 0;
  }

  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of polygon) {
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }

  let maxCount = 1;
  const steps = Math.max(4, Math.ceil((maxY - minY) / Math.max(rowStep, 1e-6)));

  for (let i = 0; i <= steps; i += 1) {
    const y = minY + ((i + 0.5) / (steps + 1)) * (maxY - minY);
    const count = scanLineIntervalCount(polygon, y);
    maxCount = Math.max(maxCount, count);
  }

  return maxCount;
}

function scanLineIntervalCount(polygon: Point[], y: number): number {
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
  return Math.floor(xs.length / 2);
}

export function isComplexFillRegion(polygon: Point[], pitch: number): boolean {
  return hasConcaveVertices(polygon) || maxScanlineIntervalCount(polygon, pitch) > 1;
}

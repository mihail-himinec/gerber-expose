import type { Point } from "./extractGeometry";

function cross(ax: number, ay: number, bx: number, by: number): number {
  return ax * by - ay * bx;
}

/** Region has reflex (concave) vertices — concentric/serpentine may bridge voids. */
function hasConcaveVertices(polygon: Point[]): boolean {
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
function maxScanlineIntervalCount(polygon: Point[], rowStep: number): number {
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

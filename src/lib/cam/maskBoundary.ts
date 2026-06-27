import type { BitmapMask } from "./bitmapFill";
import type { Point } from "./extractGeometry";

const MOORE_DX = [1, 1, 0, -1, -1, -1, 0, 1];
const MOORE_DY = [0, -1, -1, -1, 0, 1, 1, 1];

function filled(grid: Uint8Array, width: number, height: number, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= width || y >= height) {
    return false;
  }
  return grid[y * width + x] > 0;
}

function isBoundaryPixel(
  grid: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
): boolean {
  if (!filled(grid, width, height, x, y)) {
    return false;
  }
  return (
    !filled(grid, width, height, x + 1, y) ||
    !filled(grid, width, height, x - 1, y) ||
    !filled(grid, width, height, x, y + 1) ||
    !filled(grid, width, height, x, y - 1)
  );
}

/** Moore-neighbor walk — ordered outer contour of a mask component. */
export function traceGridBoundary(
  grid: Uint8Array,
  width: number,
  height: number,
): [number, number][] {
  let startX = -1;
  let startY = -1;

  outer: for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (isBoundaryPixel(grid, width, height, x, y)) {
        startX = x;
        startY = y;
        break outer;
      }
    }
  }

  if (startX < 0) {
    return [];
  }

  const points: [number, number][] = [];
  let x = startX;
  let y = startY;
  let dir = 0;
  let steps = 0;
  const maxSteps = width * height * 6;

  do {
    points.push([x + 0.5, y + 0.5]);

    let found = false;
    for (let turn = 0; turn < 8; turn += 1) {
      const nd = (dir + 6 + turn) % 8;
      const nx = x + MOORE_DX[nd];
      const ny = y + MOORE_DY[nd];
      if (filled(grid, width, height, nx, ny)) {
        x = nx;
        y = ny;
        dir = nd;
        found = true;
        break;
      }
    }

    if (!found) {
      break;
    }

    steps += 1;
  } while ((x !== startX || y !== startY || points.length < 4) && steps < maxSteps);

  return simplifyBoundary(points);
}

function simplifyBoundary(points: [number, number][]): [number, number][] {
  if (points.length <= 4) {
    return points;
  }

  const deduped: [number, number][] = [points[0]];
  for (let i = 1; i < points.length; i += 1) {
    const prev = deduped[deduped.length - 1];
    const next = points[i];
    if (Math.hypot(next[0] - prev[0], next[1] - prev[1]) > 0.25) {
      deduped.push(next);
    }
  }

  if (deduped.length > 1200) {
    const step = Math.ceil(deduped.length / 1200);
    return deduped.filter((_, index) => index % step === 0);
  }

  return deduped;
}

export function boundaryPixelsToSource(
  boundary: [number, number][],
  mask: BitmapMask,
): Point[] {
  const { minX, minY, pixelsPerUnit } = mask;
  return boundary.map(
    ([px, py]) => [minX + px / pixelsPerUnit, minY + py / pixelsPerUnit] as Point,
  );
}

export function traceComponentBoundaryPolygon(
  grid: Uint8Array,
  mask: BitmapMask,
): Point[] {
  const boundary = traceGridBoundary(grid, mask.width, mask.height);
  if (boundary.length < 3) {
    return [];
  }

  const polygon = boundaryPixelsToSource(boundary, mask);
  if (polygon.length >= 3) {
    const [fx, fy] = polygon[0];
    const [lx, ly] = polygon[polygon.length - 1];
    if (Math.hypot(fx - lx, fy - ly) > 1e-6) {
      polygon.push([fx, fy]);
    }
  }

  return polygon;
}

import type { BitmapMask } from "./bitmapFill";

export interface ComponentStats {
  id: number;
  pixelCount: number;
  minPx: number;
  minPy: number;
  maxPx: number;
  maxPy: number;
}

/** 8-connected component labeling on binary mask. labels[0] = 0 is background. */
export function labelConnectedComponents(mask: BitmapMask): {
  labels: Uint32Array;
  components: ComponentStats[];
} {
  const { grid, width, height } = mask;
  const labels = new Uint32Array(width * height);
  const components: ComponentStats[] = [];
  let nextId = 1;

  for (let py = 0; py < height; py += 1) {
    for (let px = 0; px < width; px += 1) {
      const index = py * width + px;
      if (!grid[index] || labels[index] !== 0) {
        continue;
      }

      const id = nextId;
      nextId += 1;
      let pixelCount = 0;
      let minPx = px;
      let minPy = py;
      let maxPx = px;
      let maxPy = py;

      const stack = [index];
      labels[index] = id;

      while (stack.length > 0) {
        const current = stack.pop()!;
        const cy = Math.floor(current / width);
        const cx = current - cy * width;
        pixelCount += 1;
        minPx = Math.min(minPx, cx);
        minPy = Math.min(minPy, cy);
        maxPx = Math.max(maxPx, cx);
        maxPy = Math.max(maxPy, cy);

        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) {
              continue;
            }
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) {
              continue;
            }
            const neighbor = ny * width + nx;
            if (grid[neighbor] && labels[neighbor] === 0) {
              labels[neighbor] = id;
              stack.push(neighbor);
            }
          }
        }
      }

      components.push({ id, pixelCount, minPx, minPy, maxPx, maxPy });
    }
  }

  return { labels, components };
}

export function componentGrid(
  mask: BitmapMask,
  labels: Uint32Array,
  componentId: number,
): Uint8Array {
  const { grid, width, height } = mask;
  const out = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i += 1) {
    if (labels[i] === componentId) {
      out[i] = grid[i];
    }
  }
  return out;
}

/** Boundary pixels (4-neighbor) for outline extraction. */
export function collectBoundaryPixels(
  labels: Uint32Array,
  width: number,
  height: number,
  componentId: number,
): [number, number][] {
  const boundary: [number, number][] = [];

  for (let py = 0; py < height; py += 1) {
    for (let px = 0; px < width; px += 1) {
      if (labels[py * width + px] !== componentId) {
        continue;
      }

      let isBoundary = false;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nx = px + dx;
        const ny = py + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) {
          isBoundary = true;
          break;
        }
        if (labels[ny * width + nx] !== componentId) {
          isBoundary = true;
          break;
        }
      }

      if (isBoundary) {
        boundary.push([px + 0.5, py + 0.5]);
      }
    }
  }

  return boundary;
}

/** Gift-wrapping convex hull — good enough for round/square pads from bitmap. */
export function convexHull(points: [number, number][]): [number, number][] {
  if (points.length <= 3) {
    return points;
  }

  let start = 0;
  for (let i = 1; i < points.length; i += 1) {
    const [x, y] = points[i];
    const [sx, sy] = points[start];
    if (y < sy || (y === sy && x < sx)) {
      start = i;
    }
  }

  const hull: [number, number][] = [];
  let current = start;

  do {
    hull.push(points[current]);
    let next = 0;
    for (let i = 0; i < points.length; i += 1) {
      if (next === current) {
        next = i;
        continue;
      }
      const cross = crossProduct(points[current], points[next], points[i]);
      if (cross < -1e-9 || (Math.abs(cross) <= 1e-9 && dist2(points[current], points[i]) > dist2(points[current], points[next]))) {
        next = i;
      }
    }
    current = next;
  } while (current !== start && hull.length <= points.length);

  return hull;
}

function crossProduct(
  origin: [number, number],
  a: [number, number],
  b: [number, number],
): number {
  return (a[0] - origin[0]) * (b[1] - origin[1]) - (a[1] - origin[1]) * (b[0] - origin[0]);
}

function dist2(a: [number, number], b: [number, number]): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return dx * dx + dy * dy;
}

export function pixelsToSourcePolygon(
  hull: [number, number][],
  mask: BitmapMask,
): [number, number][] {
  const { minX, minY, pixelsPerUnit } = mask;
  return hull.map(([px, py]) => [minX + px / pixelsPerUnit, minY + py / pixelsPerUnit] as [number, number]);
}

import type { BitmapMask } from "./bitmapFill";
import type { RasterGridParams } from "./exposurePitch";
import { polygonMinDimension } from "./extractGeometry";
import { traceComponentBoundaryPolygon } from "./maskBoundary";
import type { EngraveChain } from "./serpentine";

function countFilled(grid: Uint8Array): number {
  let count = 0;
  for (let i = 0; i < grid.length; i += 1) {
    if (grid[i]) {
      count += 1;
    }
  }
  return count;
}

/** Erosion: pixel survives only if the full structuring element fits inside the shape. */
export function erodeBinaryGrid(
  grid: Uint8Array,
  width: number,
  height: number,
  radiusX: number,
  radiusY: number,
): Uint8Array {
  const rx = Math.max(0, Math.ceil(radiusX));
  const ry = Math.max(0, Math.ceil(radiusY));
  if (rx === 0 && ry === 0) {
    return grid.slice();
  }

  const out = new Uint8Array(width * height);

  for (let py = 0; py < height; py += 1) {
    for (let px = 0; px < width; px += 1) {
      if (!grid[py * width + px]) {
        continue;
      }

      let keep = true;
      outer: for (let dy = -ry; dy <= ry; dy += 1) {
        const ny = py + dy;
        if (ny < 0 || ny >= height) {
          keep = false;
          break;
        }
        for (let dx = -rx; dx <= rx; dx += 1) {
          const nx = px + dx;
          if (nx < 0 || nx >= width || !grid[ny * width + nx]) {
            keep = false;
            break outer;
          }
        }
      }

      if (keep) {
        out[py * width + px] = 1;
      }
    }
  }

  return out;
}

function closeRing(points: [number, number][]): [number, number][] {
  if (points.length < 3) {
    return points;
  }
  const [fx, fy] = points[0];
  const [lx, ly] = points[points.length - 1];
  if (Math.hypot(fx - lx, fy - ly) > 1e-6) {
    return [...points, [fx, fy]];
  }
  return points;
}

/**
 * Concentric rings via mask erosion — pitch/spot in pixels, stable on jagged trace edges.
 * Outer ring first (after kerf inset), then inward every pitch step.
 */
export function generateConcentricRingsFromGrid(
  grid: Uint8Array,
  mask: BitmapMask,
  params: RasterGridParams,
  options: { skipKerf?: boolean } = {},
): EngraveChain[][] {
  const { width, height } = mask;
  const pitch = Math.max(params.rowStep, 1e-6);
  const pitchPx = Math.max(0.5, pitch * mask.pixelsPerUnit);
  const kerfPx = Math.max(0, params.spotRadius * mask.pixelsPerUnit);

  let current = grid.slice();
  if (!options.skipKerf && kerfPx >= 0.5) {
    const kerfed = erodeBinaryGrid(current, width, height, kerfPx, kerfPx);
    if (countFilled(kerfed) > 0) {
      current = kerfed;
    }
  }

  const ringGroups: EngraveChain[][] = [];
  const minDimLimit = pitch * 0.32;
  const maxRings = 5000;

  for (let ring = 0; ring < maxRings; ring += 1) {
    if (countFilled(current) === 0) {
      break;
    }

    const boundary = traceComponentBoundaryPolygon(current, mask);
    if (boundary.length < 3) {
      break;
    }

    if (polygonMinDimension(boundary) < minDimLimit && ringGroups.length > 0) {
      break;
    }

    if (polygonMinDimension(boundary) < minDimLimit && ringGroups.length === 0) {
      ringGroups.push([{ points: closeRing(boundary.map(([x, y]) => [x, y] as [number, number])) }]);
      break;
    }

    ringGroups.push([{ points: closeRing(boundary.map(([x, y]) => [x, y] as [number, number])) }]);

    const next = erodeBinaryGrid(current, width, height, pitchPx, pitchPx);
    if (countFilled(next) === 0) {
      break;
    }

    const nextBoundary = traceComponentBoundaryPolygon(next, mask);
    if (nextBoundary.length >= 3 && polygonMinDimension(nextBoundary) < minDimLimit) {
      break;
    }

    current = next;
  }

  return ringGroups;
}

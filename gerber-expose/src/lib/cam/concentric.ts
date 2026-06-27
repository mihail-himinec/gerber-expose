import { offsetPolygons, polygonArea } from "./clipperGeom";
import type { Point } from "./extractGeometry";
import { polygonMinDimension } from "./extractGeometry";
import type { EngraveChain } from "./serpentine";

export interface ConcentricOptions {
  pitch: number;
  margin: number;
  spotRadius: number;
}

export interface ConcentricResult {
  /** Outer ring first — outline pass, then inset contours. */
  ringGroups: EngraveChain[][];
  ringCount: number;
}

function ringIsSignificant(path: Point[], pitch: number): boolean {
  if (path.length < 3) {
    return false;
  }
  const minDim = polygonMinDimension(path);
  return minDim >= pitch * 0.32 && polygonArea(path) >= pitch * pitch * 0.04;
}

function closeRing(ring: Point[]): [number, number][] {
  const points: [number, number][] = ring.map(([x, y]) => [x, y]);
  if (points.length >= 3) {
    const [fx, fy] = points[0];
    const [lx, ly] = points[points.length - 1];
    if (Math.hypot(fx - lx, fy - ly) > 1e-6) {
      points.push([fx, fy]);
    }
  }
  return points;
}

/**
 * Concentric inset contours from the boundary inward.
 * For a 0.5 mm track: outer edge + inset rings every pitch — no scanline hatch.
 */
export function generateConcentricFill(
  polygon: Point[],
  options: ConcentricOptions,
): ConcentricResult {
  if (polygon.length < 3) {
    return { ringGroups: [], ringCount: 0 };
  }

  const pitch = Math.max(options.pitch, 0.01);
  const spotRadius = Math.max(options.spotRadius, pitch * 0.25);
  const maxRings = 5000;

  const ringGroups: EngraveChain[][] = [];
  let ringCount = 0;

  let current: Point[][] = [polygon];
  if (options.margin > 0) {
    const shrunk = offsetPolygons([polygon], -options.margin);
    if (shrunk.length > 0) {
      current = shrunk;
    }
  }

  // Kerf: inset tool center so the outer spot edge aligns with the Gerber boundary.
  const kerfStart = offsetPolygons(current, -spotRadius);
  if (kerfStart.length > 0 && kerfStart.some((path) => ringIsSignificant(path, pitch))) {
    current = kerfStart;
  }

  for (let ring = 0; ring < maxRings; ring += 1) {
    const significant = current.filter((path) => ringIsSignificant(path, pitch));
    if (significant.length === 0) {
      break;
    }

    const ringChains: EngraveChain[] = [];
    for (const path of significant) {
      const closed = closeRing(path);
      if (closed.length < 3) {
        continue;
      }
      ringCount += 1;
      ringChains.push({ points: [...closed] });
    }

    if (ringChains.length === 0) {
      break;
    }

    ringGroups.push(ringChains);

    const next = offsetPolygons(significant, -pitch);
    if (next.length === 0) {
      break;
    }

    const nextMinDim = Math.min(...next.map((path) => polygonMinDimension(path)));
    if (nextMinDim < pitch * 0.32) {
      break;
    }

    current = next;
  }

  return { ringGroups, ringCount };
}

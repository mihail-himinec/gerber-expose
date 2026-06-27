import { intersectPolygons, offsetPolygons, polygonArea } from "./clipperGeom";
import type { Point } from "./extractGeometry";
import { polygonMinDimension } from "./extractGeometry";
import type { EngraveChain } from "./serpentine";

export interface ConcentricOptions {
  pitch: number;
  margin: number;
  spotRadius: number;
  /** Original copper boundary — offset loops are clipped to this (not the simplified input). */
  clipParent?: Point[];
}

export interface ConcentricResult {
  /** Outer ring first — outline pass, then inset contours. */
  ringGroups: EngraveChain[][];
  ringCount: number;
}

function ringIsSignificant(path: Point[], pitch: number, allowSmall = false): boolean {
  if (path.length < 3) {
    return false;
  }
  const minDim = polygonMinDimension(path);
  const area = polygonArea(path);
  if (allowSmall) {
    return minDim > 1e-9 && area > pitch * pitch * 0.001;
  }
  return minDim >= pitch * 0.32 && area >= pitch * pitch * 0.04;
}

function clipPathsToParent(
  paths: Point[][],
  parent: Point[],
  pitch: number,
  allowSmall: boolean,
): Point[][] {
  if (parent.length < 3) {
    return paths.filter((path) => ringIsSignificant(path, pitch, allowSmall));
  }

  const clipped: Point[][] = [];
  for (const path of paths) {
    if (path.length < 3 || !ringIsSignificant(path, pitch, allowSmall)) {
      continue;
    }
    const parts = intersectPolygons([path], [parent]);
    for (const part of parts) {
      if (ringIsSignificant(part, pitch, allowSmall)) {
        clipped.push(part);
      }
    }
  }
  return clipped;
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

  const pitch = Math.max(options.pitch, 1e-6);
  const spotRadius = Math.max(options.spotRadius, pitch * 0.25);
  const maxRings = 5000;
  const stopMinDim = Math.max(spotRadius * 1.5, pitch * 0.22);
  const parent = options.clipParent ?? polygon;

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
  if (
    kerfStart.length > 0 &&
    kerfStart.some((path) => ringIsSignificant(path, pitch, true)) &&
    polygonMinDimension(polygon) >= spotRadius * 2.5
  ) {
    current = kerfStart;
  }

  for (let ring = 0; ring < maxRings; ring += 1) {
    const allowSmall = ring === 0;
    const significant = clipPathsToParent(
      current.filter((path) => ringIsSignificant(path, pitch, allowSmall)),
      parent,
      pitch,
      allowSmall,
    );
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

    const next = clipPathsToParent(
      offsetPolygons(significant, -pitch),
      parent,
      pitch,
      false,
    );
    if (next.length === 0) {
      break;
    }

    const nextMinDim = Math.min(...next.map((path) => polygonMinDimension(path)));
    if (nextMinDim < stopMinDim) {
      break;
    }

    current = next;
  }

  if (ringGroups.length === 0 && polygon.length >= 3) {
    const fallback = clipPathsToParent([polygon], parent, pitch, true);
    const paths = fallback.length > 0 ? fallback : [polygon];
    ringGroups.push(paths.map((path) => ({ points: closeRing(path) })));
    ringCount = paths.length;
  }

  return { ringGroups, ringCount };
}

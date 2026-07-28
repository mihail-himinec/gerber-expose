import { differencePolygons, offsetPolygons, orientContoursForInset, polygonArea } from "./clipperGeom";
import type { Point } from "./extractGeometry";
import { polygonMinDimension } from "./extractGeometry";
import type { EngraveChain } from "./serpentine";

export interface IslandConcentricOptions {
  pitch: number;
  margin: number;
  spotRadius: number;
}

export interface IslandConcentricResult {
  /** Outer ring first — outline pass, then inset contours. */
  ringGroups: EngraveChain[][];
  ringCount: number;
  /** Region still unfilled when rings stop (thin core) — caller may hatch it. */
  residual: Point[][];
}

function ringIsSignificant(path: Point[], pitch: number, allowSmall: boolean): boolean {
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

function significantPaths(paths: Point[][], pitch: number, allowSmall: boolean): Point[][] {
  return paths.filter((path) => ringIsSignificant(path, pitch, allowSmall));
}

/**
 * Unified contour-parallel fill for one copper island (polygon with optional holes).
 * Replaces the centerline offset strategies: bends, end caps and junction interiors
 * are handled by the polygon offset itself. Hole boundaries are ring toolpaths too —
 * they shrink the copper from the inside as the hole grows on every inset step.
 */
export function generateIslandConcentric(
  contours: Point[][],
  options: IslandConcentricOptions,
): IslandConcentricResult {
  const valid = contours.filter((c) => c.length >= 3);
  if (valid.length === 0) {
    return { ringGroups: [], ringCount: 0, residual: [] };
  }

  const pitch = Math.max(options.pitch, 1e-6);
  const spotRadius = Math.max(options.spotRadius, pitch * 0.25);
  const maxRings = 5000;

  let current = orientContoursForInset(valid, valid.length > 1);

  if (options.margin > 0) {
    const shrunk = offsetPolygons(current, -options.margin);
    if (shrunk.length > 0) {
      current = shrunk;
    }
  }

  // Kerf: inset tool center so the outer spot edge aligns with the copper boundary.
  const kerfStart = offsetPolygons(current, -spotRadius);
  if (
    kerfStart.length > 0 &&
    kerfStart.some((path) => ringIsSignificant(path, pitch, true)) &&
    Math.max(...valid.map((c) => polygonMinDimension(c))) >= spotRadius * 2.5
  ) {
    current = kerfStart;
  }

  const ringGroups: EngraveChain[][] = [];
  let ringCount = 0;
  let residual: Point[][] = [];

  for (let ring = 0; ring < maxRings; ring += 1) {
    const allowSmall = ring === 0;
    const significant = significantPaths(current, pitch, allowSmall);
    if (significant.length === 0) {
      break;
    }

    const ringChains: EngraveChain[] = [];
    for (const path of significant) {
      const closed = closeRing(path);
      if (closed.length >= 3) {
        ringCount += 1;
        ringChains.push({ points: closed });
      }
    }
    if (ringChains.length === 0) {
      break;
    }
    ringGroups.push(ringChains);

    // Advance per part: either it survives another pitch inset (concentric
    // continues) or this level was its last ring and the core must be covered
    // now. Morphological tests only — no bbox heuristics, so diagonal and
    // curved corridors classify correctly.
    const strong: Point[][] = [];
    const coreChains: EngraveChain[] = [];
    for (const part of significant) {
      const survivors = significantPaths(offsetPolygons([part], -pitch), pitch, true);
      // Region that gets no further ring: the whole part when nothing survives,
      // otherwise the part minus the surviving cores buffered back out (this
      // catches thin necks that vanished while a bulb elsewhere continued).
      let finished: Point[][];
      if (survivors.length === 0) {
        finished = [part];
      } else {
        strong.push(...survivors);
        finished = differencePolygons([part], offsetPolygons(survivors, pitch));
      }
      // Strip the current ring's spot swath — only the truly uncovered core.
      const core = significantPaths(offsetPolygons(finished, -spotRadius), pitch, true);
      for (const path of core) {
        if (offsetPolygons([path], -spotRadius).length === 0) {
          // Sliver the spot diameter spans: an outline pass is the trace
          // center pass.
          const closed = closeRing(path);
          if (closed.length >= 3) {
            ringCount += 1;
            coreChains.push({ points: closed });
          }
        } else {
          // Core wider than the spot — caller hatches it.
          residual.push(path);
        }
      }
    }
    if (coreChains.length > 0) {
      ringGroups.push(coreChains);
    }
    if (strong.length === 0) {
      break;
    }
    current = strong;
  }

  if (ringGroups.length === 0) {
    // Region too thin for rings — the boundary pass alone covers it.
    const fallback = significantPaths(current, pitch, true);
    const paths = fallback.length > 0 ? fallback : valid;
    ringGroups.push(paths.map((path) => ({ points: closeRing(path) })));
    ringCount = paths.length;
    residual = [];
  }

  return { ringGroups, ringCount, residual };
}

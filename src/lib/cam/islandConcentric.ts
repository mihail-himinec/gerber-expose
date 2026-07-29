import { differencePolygons, offsetPolygons, orientContoursForInset, polygonArea } from "./clipperGeom";
import type { Point } from "./extractGeometry";
import { polygonMinDimension } from "./extractGeometry";
import type { EngraveChain } from "./serpentine";

export interface IslandConcentricOptions {
  pitch: number;
  margin: number;
  spotRadius: number;
  debug?: (line: string) => void;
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
    // Every surviving part gets a ring — thin slivers are the center passes of
    // strands/pads, not dust. Filtering them out strands their interior beyond
    // the previous ring's spot swath (hollow pad centers).
    const significant = significantPaths(current, pitch, true);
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
    if (ringChains.length > 0) {
      ringGroups.push(ringChains);
    }

    // Compound inset: hole contours grow while outers shrink, so ring-shaped
    // stroke corridors (letters 'O'/'P'/'e', annular pads) keep their
    // counters open. Per-part insetting would treat a hole as a solid and
    // shrink it — filling the counter and breaking band coverage.
    const survivors = significantPaths(offsetPolygons(significant, -pitch), pitch, true);

    // Coverage-exact core: copper deeper than the spot swath (P⊖r) minus what
    // the next ring level can still reach (survivors⊕r). Dilation by r (not p)
    // cannot leak through notches the swaths don't cover, so necks and final
    // slivers always get their center pass; with pitch ≤ 2r this is empty
    // wherever rings alone already overlap.
    const eroded = offsetPolygons(significant, -spotRadius);
    if (eroded.length > 0) {
      const reach =
        survivors.length > 0 ? offsetPolygons(survivors, spotRadius) : [];
      const core = (reach.length > 0 ? differencePolygons(eroded, reach) : eroded).filter(
        (path) => path.length >= 3 && Math.abs(polygonArea(path)) > pitch * pitch * 1e-4,
      );
      options.debug?.(
        `ring=${ring} sig=${significant.length} surv=${survivors.length} core=${core.length} ` +
          `sigAreas=${significant.map((p) => polygonArea(p).toFixed(3)).join("/")}`,
      );
      if (core.length > 0) {
        // Split per piece: parts the spot diameter spans get outline passes
        // (band/trace center passes); wider parts go to the caller for hatch.
        // A batch-wide test would dump slivers into residual where the hatch
        // filter drops them — reopening strand gaps next to wide pad cores.
        const wideEroded = offsetPolygons(core, -spotRadius);
        if (wideEroded.length === 0) {
          const coreChains: EngraveChain[] = [];
          for (const path of core) {
            const closed = closeRing(path);
            if (closed.length >= 3) {
              ringCount += 1;
              coreChains.push({ points: closed });
            }
          }
          if (coreChains.length > 0) {
            ringGroups.push(coreChains);
          }
        } else {
          const wideReach = offsetPolygons(wideEroded, spotRadius);
          const thin = differencePolygons(core, wideReach).filter(
            (path) => path.length >= 3 && Math.abs(polygonArea(path)) > pitch * pitch * 1e-4,
          );
          const coreChains: EngraveChain[] = [];
          for (const path of thin) {
            const closed = closeRing(path);
            if (closed.length >= 3) {
              ringCount += 1;
              coreChains.push({ points: closed });
            }
          }
          if (coreChains.length > 0) {
            ringGroups.push(coreChains);
          }
          // wideReach = (core⊖r)⊕r ⊆ core — the pieces wider than the spot,
          // in closed form (slight over-cover ≤ r overlaps the ring swaths).
          residual.push(...wideReach.filter((path) => path.length >= 3));
        }
      }
    }
    if (survivors.length === 0) {
      break;
    }
    current = survivors;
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

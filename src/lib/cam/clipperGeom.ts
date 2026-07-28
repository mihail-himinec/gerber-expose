import {
  ClipperOffset,
  FillRule,
  JoinType,
  EndType,
  difference as clipperDifference,
  inflatePaths,
  intersect as clipperIntersect,
  union as clipperUnion,
} from "clipper2-ts";
import type { Path64, Paths64 } from "clipper2-ts";

import type { Point } from "./extractGeometry";

/** Integer scaling for Clipper2 Path64 (sub-µm precision at inch/mm PCB coords). */
export const CLIPPER_SCALE = 10000;

export function toPath64(points: Point[]): Path64 {
  return points.map(([x, y]) => ({
    x: Math.round(x * CLIPPER_SCALE),
    y: Math.round(y * CLIPPER_SCALE),
  }));
}

export function toPaths64(polygons: Point[][]): Paths64 {
  return polygons
    .filter((poly) => poly.length >= 3)
    .map((poly) => toPath64(poly));
}

export function fromPaths64(paths: Paths64): Point[][] {
  return paths
    .filter((path) => path.length >= 3)
    .map((path) => path.map(({ x, y }) => [x / CLIPPER_SCALE, y / CLIPPER_SCALE] as Point));
}

/** NonZero union of simple outer contours. Prefer unionPolygonsEvenOdd when the
 *  input may include nested holes (letter counters, annular rings). */
export function unionPolygons(polygons: Point[][]): Point[][] {
  const paths = toPaths64(polygons);
  if (paths.length === 0) {
    return [];
  }
  if (paths.length === 1) {
    return fromPaths64(paths);
  }

  const result = clipperUnion(paths, FillRule.NonZero);
  return fromPaths64(result);
}

/** Union with even-odd rule — keeps nested holes (e.g. the bowl of "o", annular voids). */
export function unionPolygonsEvenOdd(polygons: Point[][]): Point[][] {
  const paths = toPaths64(polygons);
  if (paths.length === 0) {
    return [];
  }
  const result = clipperUnion(paths, FillRule.EvenOdd);
  return fromPaths64(result);
}

export function intersectPolygons(subject: Point[][], clip: Point[][]): Point[][] {
  const subjectPaths = toPaths64(subject);
  const clipPaths = toPaths64(clip);
  if (subjectPaths.length === 0 || clipPaths.length === 0) {
    return [];
  }

  const result = clipperIntersect(subjectPaths, clipPaths, FillRule.NonZero);
  return fromPaths64(result);
}

/** subject − clip (e.g. LPD pour minus LPC cuts). */
export function differencePolygons(subject: Point[][], clip: Point[][]): Point[][] {
  const subjectPaths = toPaths64(subject);
  const clipPaths = toPaths64(clip);
  if (subjectPaths.length === 0) {
    return [];
  }
  if (clipPaths.length === 0) {
    return fromPaths64(subjectPaths);
  }

  const result = clipperDifference(subjectPaths, clipPaths, FillRule.NonZero);
  return fromPaths64(result);
}

/** Union overlapping copper — no morphological heal (avoids bridging nearby islands).
 *  Do NOT call this on outer+hole compound sets — use unionPolygonsEvenOdd instead,
 *  otherwise NonZero fill fills letter counters and annular voids. */
export function cleanMergedPolygons(polygons: Point[][]): Point[][] {
  if (polygons.length === 0) {
    return [];
  }
  return unionPolygons(polygons);
}

/**
 * Clipper polygon offset (inset/outset).
 * Contours that may contain holes must be oriented (outer CCW, holes CW) before a
 * negative offset, or Clipper may expand holes / collapse regions.
 */
export function offsetPolygons(polygons: Point[][], deltaSource: number): Point[][] {
  const paths = toPaths64(polygons);
  if (paths.length === 0) {
    return [];
  }

  const delta = Math.round(deltaSource * CLIPPER_SCALE);
  if (delta === 0) {
    return fromPaths64(paths);
  }

  const result = inflatePaths(paths, delta, JoinType.Round, EndType.Polygon);
  return fromPaths64(result);
}

/**
 * Buffer an open polyline (trace centerline) into closed polygon(s).
 * Round joins + round caps — smooth corners at trace bends.
 */
export function bufferOpenPolyline(points: Point[], radiusSource: number): Point[][] {
  return bufferStrokePolyline(points, radiusSource, false);
}

/** Buffer a Gerber stroke centerline to a filled footprint polygon. */
export function bufferStrokePolyline(
  points: Point[],
  radiusSource: number,
  closed: boolean,
): Point[][] {
  if (points.length < 2 || radiusSource <= 0) {
    return [];
  }

  let loop = points;
  if (closed && points.length >= 3) {
    const [fx, fy] = points[0];
    const [lx, ly] = points[points.length - 1];
    if (Math.hypot(fx - lx, fy - ly) > 0.0005) {
      loop = [...points, [fx, fy]];
    }
  }

  const path = toPath64(loop);
  if (path.length < 2) {
    return [];
  }

  const delta = Math.round(radiusSource * CLIPPER_SCALE);
  const arcTol = Math.max(1, Math.round(radiusSource * CLIPPER_SCALE * 0.04));
  const offset = new ClipperOffset(2, arcTol);
  offset.addPath(path, JoinType.Round, closed ? EndType.Polygon : EndType.Round);
  const solution: Paths64 = [];
  offset.execute(delta, solution);
  return fromPaths64(solution);
}

function pathsFromSolution(solution: Paths64, minLength = 2): Point[][] {
  return solution
    .filter((path) => path.length >= minLength)
    .map((path) => path.map(({ x, y }) => [x / CLIPPER_SCALE, y / CLIPPER_SCALE] as Point));
}

function pickOffsetSide(
  centerline: Point[],
  candidates: Point[][],
  deltaSource: number,
): Point[] {
  if (candidates.length === 0) {
    return [];
  }
  if (candidates.length === 1) {
    return candidates[0];
  }

  const midIndex = Math.min(Math.floor((centerline.length - 1) / 2), centerline.length - 2);
  const [ax, ay] = centerline[midIndex];
  const [bx, by] = centerline[midIndex + 1];
  const dx = bx - ax;
  const dy = by - ay;
  const wantLeft = deltaSource > 0;

  let best = candidates[0];
  let bestScore = -Infinity;
  for (const candidate of candidates) {
    const sample = candidate[Math.floor(candidate.length / 2)];
    const cross = dx * (sample[1] - ay) - dy * (sample[0] - ax);
    const score = wantLeft ? cross : -cross;
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

/** Single-sided parallel offset of a centerline — round joins/caps via Clipper. */
export function offsetCenterlinePass(
  centerline: Point[],
  deltaSource: number,
  closed: boolean,
): Point[] {
  if (centerline.length < 2 || Math.abs(deltaSource) < 1e-9) {
    return centerline.map(([x, y]) => [x, y] as Point);
  }

  let loop = centerline;
  if (closed && centerline.length >= 3) {
    const [fx, fy] = centerline[0];
    const [lx, ly] = centerline[centerline.length - 1];
    if (Math.hypot(fx - lx, fy - ly) > 0.0005) {
      loop = [...centerline, centerline[0]];
    }
  }
  const path = toPath64(loop);
  const delta = Math.round(deltaSource * CLIPPER_SCALE);
  const arcTol = Math.max(1, Math.round(Math.abs(deltaSource) * CLIPPER_SCALE * 0.04));
  const co = new ClipperOffset(2, arcTol);
  co.addPath(path, JoinType.Round, closed ? EndType.Polygon : EndType.Round);
  const solution: Paths64 = [];
  co.execute(delta, solution);

  const candidates = pathsFromSolution(solution, 2);
  if (candidates.length === 0) {
    return [];
  }

  if (closed) {
    return candidates.reduce((best, candidate) =>
      candidate.length > best.length ? candidate : best,
    );
  }

  return pickOffsetSide(centerline, candidates, deltaSource);
}

export function polygonArea(polygon: Point[]): number {
  if (polygon.length < 3) {
    return 0;
  }

  let sum = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const [x1, y1] = polygon[i];
    const [x2, y2] = polygon[(i + 1) % polygon.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

function signedPolygonArea(polygon: Point[]): number {
  if (polygon.length < 3) {
    return 0;
  }
  let sum = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const [x1, y1] = polygon[i];
    const [x2, y2] = polygon[(i + 1) % polygon.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

function pointInContour(point: Point, polygon: Point[]): boolean {
  const [px, py] = point;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > py !== yj > py) {
      const xCross = xi + ((py - yi) / (yj - yi)) * (xj - xi);
      if (xCross > px) {
        inside = !inside;
      }
    }
  }
  return inside;
}

/**
 * Orient contours for Clipper inset: outers CCW (positive area), holes CW.
 * Nesting depth uses the smallest containing polygon as parent — stable on
 * touching / shared-edge contours where a raw probe-point count fails.
 */
export function orientContoursForInset(contours: Point[][], compound = true): Point[][] {
  if (!compound || contours.length <= 1) {
    return contours.map((c) => (signedPolygonArea(c) < 0 ? [...c].reverse() : c));
  }

  const areas = contours.map((c) => Math.abs(signedPolygonArea(c)));
  const parent = new Array<number>(contours.length).fill(-1);

  for (let i = 0; i < contours.length; i += 1) {
    const probe = contours[i][0];
    let bestParent = -1;
    let bestArea = Infinity;
    for (let j = 0; j < contours.length; j += 1) {
      if (j === i || contours[j].length < 3) {
        continue;
      }
      if (areas[j] <= areas[i]) {
        continue;
      }
      if (!pointInContour(probe, contours[j])) {
        continue;
      }
      if (areas[j] < bestArea) {
        bestParent = j;
        bestArea = areas[j];
      }
    }
    parent[i] = bestParent;
  }

  return contours.map((c, i) => {
    let depth = 0;
    let current = parent[i];
    while (current !== -1) {
      depth += 1;
      current = parent[current];
    }
    const wantOuter = depth % 2 === 0;
    const isCCW = signedPolygonArea(c) > 0;
    return isCCW === wantOuter ? c : [...c].reverse();
  });
}

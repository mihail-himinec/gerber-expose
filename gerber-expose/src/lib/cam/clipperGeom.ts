import {
  ClipperOffset,
  FillRule,
  JoinType,
  EndType,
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

export function intersectPolygons(subject: Point[][], clip: Point[][]): Point[][] {
  const subjectPaths = toPaths64(subject);
  const clipPaths = toPaths64(clip);
  if (subjectPaths.length === 0 || clipPaths.length === 0) {
    return [];
  }

  const result = clipperIntersect(subjectPaths, clipPaths, FillRule.NonZero);
  return fromPaths64(result);
}

/** Union overlapping copper — no morphological heal (avoids bridging nearby islands). */
export function cleanMergedPolygons(polygons: Point[][]): Point[][] {
  if (polygons.length === 0) {
    return [];
  }
  return unionPolygons(polygons);
}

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
  if (points.length < 2 || radiusSource <= 0) {
    return [];
  }

  const path = toPath64(points);
  if (path.length < 2) {
    return [];
  }

  const delta = Math.round(radiusSource * CLIPPER_SCALE);
  const arcTol = Math.max(1, Math.round(radiusSource * CLIPPER_SCALE * 0.04));
  const offset = new ClipperOffset(2, arcTol);
  offset.addPath(path, JoinType.Round, EndType.Round);
  const solution: Paths64 = [];
  offset.execute(delta, solution);
  return fromPaths64(solution);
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

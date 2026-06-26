import ClipperLib from "js-clipper";

import type { Point } from "./extractGeometry";

const SCALE = 10000;

export interface HatchSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface HatchOptions {
  linePitch: number;
  margin: number;
}

export function unionPolygons(polygons: Point[][]): Point[][] {
  if (polygons.length === 0) {
    return [];
  }

  const clipper = new ClipperLib.Clipper();
  clipper.AddPaths(toClipperPaths(polygons), ClipperLib.PolyType.ptSubject, true);

  const solution: ClipperLib.Paths = [];
  clipper.Execute(
    ClipperLib.ClipType.ctUnion,
    solution,
    ClipperLib.PolyFillType.pftNonZero,
    ClipperLib.PolyFillType.pftNonZero,
  );

  return fromClipperPaths(solution);
}

export function generateHatch(
  polygons: Point[][],
  bbox: { minX: number; minY: number; maxX: number; maxY: number },
  options: HatchOptions,
): HatchSegment[] {
  const merged = unionPolygons(polygons);
  if (merged.length === 0) {
    return [];
  }

  const pitch = Math.max(options.linePitch, 0.01);
  const minY = bbox.minY - options.margin;
  const maxY = bbox.maxY + options.margin;
  const segments: HatchSegment[] = [];

  for (let y = minY; y <= maxY; y += pitch) {
    const intervals = scanLineIntervals(merged, y);
    for (const [x1, x2] of intervals) {
      if (x2 - x1 >= 0.01) {
        segments.push({ x1, y1: y, x2, y2: y });
      }
    }
  }

  return segments;
}

function scanLineIntervals(polygons: Point[][], y: number): [number, number][] {
  const xs: number[] = [];

  for (const poly of polygons) {
    for (let i = 0; i < poly.length; i += 1) {
      const [x1, y1] = poly[i];
      const [x2, y2] = poly[(i + 1) % poly.length];

      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        const t = (y - y1) / (y2 - y1);
        xs.push(x1 + t * (x2 - x1));
      }
    }
  }

  xs.sort((a, b) => a - b);

  const intervals: [number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) {
    intervals.push([xs[i], xs[i + 1]]);
  }

  return intervals;
}

function toClipperPaths(polygons: Point[][]): ClipperLib.Paths {
  return polygons.map((poly) =>
    poly.map(([x, y]) => ({
      X: Math.round(x * SCALE),
      Y: Math.round(y * SCALE),
    })),
  );
}

function fromClipperPaths(paths: ClipperLib.Paths): Point[][] {
  return paths.map((path) =>
    path.map(({ X, Y }) => [X / SCALE, Y / SCALE] as Point),
  );
}

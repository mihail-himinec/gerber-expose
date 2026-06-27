import {
  ARC,
  CIRCLE,
  IMAGE_PATH,
  IMAGE_REGION,
  IMAGE_SHAPE,
  LINE,
  OUTLINE,
  POLYGON,
  RECTANGLE,
  type ImageGraphic,
  type ImagePath,
  type ImageRegion,
  type ImageTree,
  type PathSegment,
  type Position,
  type Shape,
} from "@tracespace/plotter";

import { bufferOpenPolyline } from "./clipperGeom";

export type Point = [number, number];

const ARC_STEPS = 24;

export function extractLayerPolygonsFromPlot(tree: ImageTree): Point[][] {
  const polygons: Point[][] = [];

  for (const child of tree.children) {
    collectGraphicPolygons(child, polygons);
  }

  return polygons.filter((poly) => poly.length >= 3);
}

/** Flip Y: plot space (Gerber) → SVG display space (tracespace renderer). */
export function plotPolygonsToSvg(polygons: Point[][]): Point[][] {
  return polygons.map((polygon) => polygon.map(([x, y]) => [x, -y] as Point));
}

/** @deprecated Use extractLayerPolygonsFromPlot */
export function extractCopperPolygons(tree: ImageTree): Point[][] {
  return extractLayerPolygonsFromPlot(tree);
}

function collectGraphicPolygons(graphic: ImageGraphic, polygons: Point[][]): void {
  switch (graphic.type) {
    case IMAGE_REGION:
      appendRegionPolygons(graphic, polygons);
      break;
    case IMAGE_PATH:
      appendPathPolygon(graphic, polygons);
      break;
    case IMAGE_SHAPE:
      appendShapePolygons(graphic.shape, polygons);
      break;
  }
}

function appendRegionPolygons(region: ImageRegion, polygons: Point[][]): void {
  const closed = segmentsToPolygon(region.segments);
  if (closed.length >= 3) {
    polygons.push(closed);
  }
}

function appendPathPolygon(path: ImagePath, polygons: Point[][]): void {
  const width = Math.max(path.width, 0.01);
  const half = width / 2;
  const points = segmentsToPoints(path.segments);
  if (points.length < 2) {
    return;
  }

  const closed =
    points.length >= 3 &&
    distance(points[0], points[points.length - 1]) <= Math.max(width * 0.05, 0.0002);

  if (closed) {
    polygons.push(closePolygon(points));
    return;
  }

  polygons.push(...bufferOpenPolyline(points, half));
}

function appendShapePolygons(shape: Shape, polygons: Point[][]): void {
  switch (shape.type) {
    case CIRCLE:
      polygons.push(
        approximateCircle(shape.cx, shape.cy, shape.r, circleSteps(shape.r)),
      );
      break;
    case RECTANGLE: {
      const x2 = shape.x + shape.xSize;
      const y2 = shape.y + shape.ySize;
      polygons.push([
        [shape.x, shape.y],
        [x2, shape.y],
        [x2, y2],
        [shape.x, y2],
      ]);
      break;
    }
    case POLYGON:
      if (shape.points.length >= 3) {
        polygons.push(shape.points.map(([x, y]) => [x, y] as Point));
      }
      break;
    case OUTLINE: {
      const closed = segmentsToPolygon(shape.segments);
      if (closed.length >= 3) {
        polygons.push(closed);
      }
      break;
    }
    default:
      break;
  }
}

function circleSteps(radius: number): number {
  return Math.max(16, Math.min(64, Math.ceil(radius * ARC_STEPS * 8)));
}

function segmentsToPoints(segments: PathSegment[]): Point[] {
  if (segments.length === 0) {
    return [];
  }

  const points: Point[] = [[segments[0].start[0], segments[0].start[1]]];

  for (const segment of segments) {
    if (segment.type === LINE) {
      points.push([segment.end[0], segment.end[1]]);
      continue;
    }

    const arcPoints = approximateArc(segment);
    for (const point of arcPoints) {
      points.push(point);
    }
  }

  return dedupePoints(points);
}

function segmentsToPolygon(segments: PathSegment[]): Point[] {
  const points = segmentsToPoints(segments);
  return closePolygon(points);
}

function closePolygon(points: Point[]): Point[] {
  if (points.length < 3) {
    return points;
  }

  const first = points[0];
  const last = points[points.length - 1];
  if (distance(first, last) > 0.0005) {
    return [...points, first];
  }
  return points;
}

function approximateArc(
  segment: Extract<PathSegment, { type: typeof ARC }>,
): Point[] {
  const [_, __, startAngle] = segment.start;
  const [ex, ey, endAngle] = segment.end;
  const [cx, cy] = segment.center;
  const radius = segment.radius;

  let delta = endAngle - startAngle;
  if (delta <= 0) {
    delta += Math.PI * 2;
  }

  const steps = Math.max(6, Math.ceil((delta / (Math.PI * 2)) * ARC_STEPS));
  const points: Point[] = [];

  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const angle = startAngle + delta * t;
    points.push([cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]);
  }

  points.push([ex, ey]);
  return points;
}

function approximateCircle(cx: number, cy: number, r: number, steps: number): Point[] {
  const points: Point[] = [];
  for (let i = 0; i < steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2;
    points.push([cx + Math.cos(angle) * r, cy + Math.sin(angle) * r]);
  }
  return points;
}

function dedupePoints(points: Point[]): Point[] {
  if (points.length === 0) {
    return points;
  }

  const result: Point[] = [points[0]];
  for (let i = 1; i < points.length; i += 1) {
    if (distance(points[i], result[result.length - 1]) > 0.0005) {
      result.push(points[i]);
    }
  }
  return result;
}

function distance(a: Position | Point, b: Position | Point): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

export function boundingBox(polygons: Point[][]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const poly of polygons) {
    for (const [x, y] of poly) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }

  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }

  return { minX, minY, maxX, maxY };
}

export function polygonMinDimension(polygon: Point[]): number {
  const { minX, minY, maxX, maxY } = boundingBox([polygon]);
  return Math.min(maxX - minX, maxY - minY);
}

export function polygonAspectRatio(polygon: Point[]): number {
  const { minX, minY, maxX, maxY } = boundingBox([polygon]);
  const w = maxX - minX;
  const h = maxY - minY;
  const minDim = Math.min(w, h);
  if (minDim <= 0) {
    return Infinity;
  }
  return Math.max(w, h) / minDim;
}

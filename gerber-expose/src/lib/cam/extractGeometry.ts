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

export type Point = [number, number];

const ARC_STEPS = 16;

export function extractCopperPolygons(tree: ImageTree): Point[][] {
  const polygons: Point[][] = [];

  for (const child of tree.children) {
    collectGraphicPolygons(child, polygons);
  }

  return polygons.filter((poly) => poly.length >= 3);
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

  for (let i = 0; i < points.length - 1; i += 1) {
    const quad = strokeQuad(points[i], points[i + 1], half);
    if (quad.length >= 3) {
      polygons.push(quad);
    }
  }
}

function appendShapePolygons(shape: Shape, polygons: Point[][]): void {
  switch (shape.type) {
    case CIRCLE:
      polygons.push(
        approximateCircle(shape.cx, shape.cy, shape.r, Math.max(12, ARC_STEPS)),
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
  if (points.length < 3) {
    return points;
  }

  const first = points[0];
  const last = points[points.length - 1];
  if (distance(first, last) > 0.001) {
    points.push(first);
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

  const steps = Math.max(4, Math.ceil((delta / (Math.PI * 2)) * ARC_STEPS));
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

function strokeQuad(a: Point, b: Point, half: number): Point[] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len < 0.0001) {
    return approximateCircle(a[0], a[1], half, 8);
  }

  const nx = (-dy / len) * half;
  const ny = (dx / len) * half;

  return [
    [a[0] + nx, a[1] + ny],
    [b[0] + nx, b[1] + ny],
    [b[0] - nx, b[1] - ny],
    [a[0] - nx, a[1] - ny],
  ];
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

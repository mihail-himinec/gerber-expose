import {
  ARC,
  CIRCLE,
  LINE,
  OUTLINE,
  POLYGON,
  RECTANGLE,
  type PathSegment,
  type Position,
  type RectangleShape,
  type Shape,
} from "../gerber/own/plotTypes";

export type Point = [number, number];

const ARC_STEPS = 24;

function regionPolygonFromSegments(segments: PathSegment[]): Point[] {
  return segmentsToPolygon(segments);
}

/** Pen-up separated closed contours from an IMAGE_REGION graphic (outer + holes). */
export function regionContoursFromSegments(segments: PathSegment[]): Point[][] {
  const contours: Point[][] = [];
  for (const chain of pathSubchainsFromSegments(segments)) {
    if (chain.length >= 3) {
      contours.push(closePolygon(chain));
    }
  }
  if (contours.length === 0) {
    const fallback = regionPolygonFromSegments(segments);
    if (fallback.length >= 3) {
      contours.push(fallback);
    }
  }
  return contours;
}

export function pathIsClosed(centerline: Point[], width: number): boolean {
  return (
    centerline.length >= 3 &&
    distance(centerline[0], centerline[centerline.length - 1]) <= Math.max(width * 0.05, 0.0002)
  );
}

/**
 * Rectangle pad → polygon, honoring the Gerber corner radius (`r`).
 * Rounded pads (EasyEDA/KiCad oblong pads) otherwise become sharp rectangles whose
 * corners poke into the pour clearance and short to the copper fill.
 */
export function rectangleShapeToPolygon(shape: RectangleShape): Point[] {
  const { x, y, xSize, ySize } = shape;
  const x2 = x + xSize;
  const y2 = y + ySize;
  const r = Math.min(shape.r ?? 0, xSize / 2, ySize / 2);

  if (r <= 1e-9) {
    return [
      [x, y],
      [x2, y],
      [x2, y2],
      [x, y2],
    ];
  }

  const steps = Math.max(4, Math.min(24, Math.ceil(r * ARC_STEPS * 12)));
  const points: Point[] = [];
  const arc = (cx: number, cy: number, from: number, to: number): void => {
    for (let i = 0; i <= steps; i += 1) {
      const t = from + (to - from) * (i / steps);
      points.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]);
    }
  };

  const HALF_PI = Math.PI / 2;
  arc(x2 - r, y + r, -HALF_PI, 0); // bottom-right
  arc(x2 - r, y2 - r, 0, HALF_PI); // top-right
  arc(x + r, y2 - r, HALF_PI, Math.PI); // top-left
  arc(x + r, y + r, Math.PI, Math.PI + HALF_PI); // bottom-left
  return points;
}

export function shapeToPolygon(shape: Shape): Point[] | null {
  switch (shape.type) {
    case CIRCLE:
      return approximateCircle(shape.cx, shape.cy, shape.r, circleSteps(shape.r));
    case RECTANGLE:
      return rectangleShapeToPolygon(shape);
    case POLYGON:
      return shape.points.length >= 3
        ? shape.points.map(([x, y]) => [x, y] as Point)
        : null;
    case OUTLINE: {
      const closed = segmentsToPolygon(shape.segments);
      return closed.length >= 3 ? closed : null;
    }
    default:
      return null;
  }
}

function circleSteps(radius: number): number {
  return Math.max(24, Math.min(96, Math.ceil(radius * ARC_STEPS * 12)));
}

function segmentsToPoints(segments: PathSegment[]): Point[] {
  return pathSubchainsFromSegments(segments).flat();
}

/**
 * Split plot path at pen-up gaps. Each subchain is one continuous Gerber stroke.
 * Without this, disjoint D01 chains become phantom lines through voids.
 */
export function pathSubchainsFromSegments(
  segments: PathSegment[],
  gapTolerance = 0.0008,
): Point[][] {
  if (segments.length === 0) {
    return [];
  }

  const chains: Point[][] = [];
  let current: Point[] = [];

  const flush = (): void => {
    if (current.length >= 2) {
      chains.push(current);
    }
    current = [];
  };

  for (const segment of segments) {
    const start: Point = [segment.start[0], segment.start[1]];

    if (current.length === 0) {
      current.push(start);
    } else {
      const last = current[current.length - 1];
      if (distance(last, start) > gapTolerance) {
        flush();
        current.push(start);
      } else if (distance(last, start) > 0.0005) {
        current.push(start);
      }
    }

    if (segment.type === LINE) {
      current.push([segment.end[0], segment.end[1]]);
      continue;
    }

    for (const point of approximateArc(segment)) {
      current.push(point);
    }
  }

  flush();
  return chains;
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

  // tracespace plotter normalizes arc endpoints per Gerber direction:
  // CCW (G03) → endAngle > startAngle; CW (G02) → startAngle > endAngle.
  // Do not force a positive sweep — that turns 90° corner rounds into 270° loops
  // that bulge inward (looks like mounting-hole cutouts on the board outline).
  const delta = endAngle - startAngle;

  const steps = Math.max(6, Math.ceil((Math.abs(delta) / (Math.PI * 2)) * ARC_STEPS));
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

import type { Point } from "./extractGeometry";

function perpendicularDistance(point: Point, lineStart: Point, lineEnd: Point): number {
  const dx = lineEnd[0] - lineStart[0];
  const dy = lineEnd[1] - lineStart[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-18) {
    return Math.hypot(point[0] - lineStart[0], point[1] - lineStart[1]);
  }
  const t =
    ((point[0] - lineStart[0]) * dx + (point[1] - lineStart[1]) * dy) / lenSq;
  const projX = lineStart[0] + t * dx;
  const projY = lineStart[1] + t * dy;
  return Math.hypot(point[0] - projX, point[1] - projY);
}

function rdpOpen(points: Point[], epsilon: number): Point[] {
  if (points.length <= 2) {
    return points;
  }

  let maxDistance = 0;
  let index = 0;
  const end = points.length - 1;

  for (let i = 1; i < end; i += 1) {
    const distance = perpendicularDistance(points[i], points[0], points[end]);
    if (distance > maxDistance) {
      maxDistance = distance;
      index = i;
    }
  }

  if (maxDistance <= epsilon) {
    return [points[0], points[end]];
  }

  const left = rdpOpen(points.slice(0, index + 1), epsilon);
  const right = rdpOpen(points.slice(index), epsilon);
  return [...left.slice(0, -1), ...right];
}

/** Ramer–Douglas–Peucker — removes pixel staircase from traced mask boundaries. */
export function simplifyRdp(polygon: Point[], epsilon: number, closed = true): Point[] {
  if (polygon.length <= 3 || epsilon <= 0) {
    return polygon;
  }

  const last = polygon[polygon.length - 1];
  const first = polygon[0];
  const isClosed =
    closed && Math.hypot(last[0] - first[0], last[1] - first[1]) < Math.max(epsilon, 1e-9);

  const open = isClosed ? polygon.slice(0, -1) : [...polygon];
  if (open.length <= 3) {
    return polygon;
  }

  open.push(open[0]);
  const simplified = rdpOpen(open, epsilon);
  if (simplified.length < 3) {
    return polygon;
  }

  if (isClosed) {
    const [fx, fy] = simplified[0];
    const [lx, ly] = simplified[simplified.length - 1];
    if (Math.hypot(fx - lx, fy - ly) > 1e-9) {
      simplified.push([fx, fy]);
    }
  }

  return simplified;
}

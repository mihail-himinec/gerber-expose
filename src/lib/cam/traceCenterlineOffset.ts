import type { Point } from "./extractGeometry";

function resampleSegment(a: Point, b: Point, step: number): Point[] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 1e-9) {
    return [a];
  }

  const steps = Math.max(2, Math.ceil(len / Math.max(step, 1e-6)));
  const points: Point[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    points.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return points;
}

function appendPoints(chain: Point[], extra: Point[]): void {
  for (const point of extra) {
    if (chain.length === 0) {
      chain.push(point);
      continue;
    }
    const last = chain[chain.length - 1];
    if (Math.hypot(point[0] - last[0], point[1] - last[1]) > 1e-8) {
      chain.push(point);
    }
  }
}

function normalizeDir(dx: number, dy: number): Point | null {
  const len = Math.hypot(dx, dy);
  if (len < 1e-12) {
    return null;
  }
  return [dx / len, dy / len];
}

function offsetEdgeLine(a: Point, b: Point, offset: number): { start: Point; end: Point } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dir = normalizeDir(dx, dy);
  if (!dir) {
    return { start: [a[0], a[1]], end: [b[0], b[1]] };
  }

  const side = offset > 0 ? 1 : -1;
  const d = Math.abs(offset);
  const nx = -dir[1] * side;
  const ny = dir[0] * side;
  return {
    start: [a[0] + nx * d, a[1] + ny * d],
    end: [b[0] + nx * d, b[1] + ny * d],
  };
}

function vertexTurnCross(prev: Point, vertex: Point, next: Point): number {
  const ax = vertex[0] - prev[0];
  const ay = vertex[1] - prev[1];
  const bx = next[0] - vertex[0];
  const by = next[1] - vertex[1];
  return ax * by - ay * bx;
}

function isOuterCornerForOffset(cross: number, offset: number): boolean {
  return offset > 0 ? cross < 0 : cross > 0;
}

/** 45° Gerber chamfer between segment directions. */
function isChamferVertex(prev: Point, vertex: Point, next: Point): boolean {
  const inDir = normalizeDir(vertex[0] - prev[0], vertex[1] - prev[1]);
  const outDir = normalizeDir(next[0] - vertex[0], next[1] - vertex[1]);
  if (!inDir || !outDir) {
    return false;
  }

  const dot = Math.max(-1, Math.min(1, inDir[0] * outDir[0] + inDir[1] * outDir[1]));
  const angle = Math.acos(dot);
  const chamfer = Math.PI / 4;
  return Math.abs(angle - chamfer) < 0.15;
}

function lineLineIntersection(
  p1: Point,
  d1: Point,
  p2: Point,
  d2: Point,
): Point | null {
  const cross = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(cross) < 1e-14) {
    return null;
  }
  const dx = p2[0] - p1[0];
  const dy = p2[1] - p1[1];
  const t = (dx * d2[1] - dy * d2[0]) / cross;
  return [p1[0] + t * d1[0], p1[1] + t * d1[1]];
}

function pickExteriorSweep(
  a0: number,
  a1: number,
  vertex: Point,
  prev: Point,
  next: Point,
): number {
  let sweepShort = a1 - a0;
  if (sweepShort > Math.PI) {
    sweepShort -= 2 * Math.PI;
  } else if (sweepShort <= -Math.PI) {
    sweepShort += 2 * Math.PI;
  }
  const sweepLong = sweepShort > 0 ? sweepShort - 2 * Math.PI : sweepShort + 2 * Math.PI;

  const inDir = normalizeDir(vertex[0] - prev[0], vertex[1] - prev[1]);
  if (!inDir) {
    return sweepShort;
  }

  const midOnExterior = (sweep: number): boolean => {
    const mid = a0 + sweep / 2;
    const px = Math.cos(mid);
    const py = Math.sin(mid);
    const side = inDir[0] * py - inDir[1] * px;
    const cross = vertexTurnCross(prev, vertex, next);
    return cross > 0 ? side > 0 : side < 0;
  };

  return midOnExterior(sweepShort) ? sweepShort : sweepLong;
}

function roundJoinAtVertex(
  prev: Point,
  vertex: Point,
  next: Point,
  offset: number,
  arcStep: number,
): Point[] {
  const pIn = offsetEdgeLine(prev, vertex, offset).end;
  const pOut = offsetEdgeLine(vertex, next, offset).start;
  const radius = Math.abs(offset);
  const a0 = Math.atan2(pIn[1] - vertex[1], pIn[0] - vertex[0]);
  const a1 = Math.atan2(pOut[1] - vertex[1], pOut[0] - vertex[0]);
  const sweep = pickExteriorSweep(a0, a1, vertex, prev, next);

  if (Math.abs(sweep) < 1e-6) {
    return [pOut];
  }

  const steps = Math.max(2, Math.ceil((Math.abs(sweep) * radius) / Math.max(arcStep, 1e-6)));
  const points: Point[] = [];
  for (let step = 1; step <= steps; step += 1) {
    const angle = a0 + (sweep * step) / steps;
    points.push([vertex[0] + Math.cos(angle) * radius, vertex[1] + Math.sin(angle) * radius]);
  }
  return points;
}

function concaveMiterAtVertex(
  prev: Point,
  vertex: Point,
  next: Point,
  offset: number,
): Point[] {
  const pIn = offsetEdgeLine(prev, vertex, offset).end;
  const pOut = offsetEdgeLine(vertex, next, offset).start;
  const inDir = normalizeDir(vertex[0] - prev[0], vertex[1] - prev[1]);
  const outDir = normalizeDir(next[0] - vertex[0], next[1] - vertex[1]);
  if (!inDir || !outDir) {
    return [pOut];
  }

  const hit = lineLineIntersection(pIn, inDir, pOut, outDir);
  if (!hit) {
    return [pOut];
  }
  return [hit];
}

function vertexJoinPoints(
  prev: Point,
  vertex: Point,
  next: Point,
  offset: number,
  arcStep: number,
): Point[] {
  const pIn = offsetEdgeLine(prev, vertex, offset).end;
  const pOut = offsetEdgeLine(vertex, next, offset).start;
  const gap = Math.hypot(pOut[0] - pIn[0], pOut[1] - pIn[1]);
  if (gap < arcStep * 0.2) {
    return [pOut];
  }

  const cross = vertexTurnCross(prev, vertex, next);
  const chamfer = isChamferVertex(prev, vertex, next);
  const outer = isOuterCornerForOffset(cross, offset);

  if (chamfer && outer) {
    return resampleSegment(pIn, pOut, arcStep).slice(1);
  }

  if (outer) {
    return roundJoinAtVertex(prev, vertex, next, offset, arcStep);
  }

  return concaveMiterAtVertex(prev, vertex, next, offset);
}

/**
 * Single-sided parallel offset of an open/closed centerline without Clipper open-path
 * offset. Round joins on convex bends; miter on concave; straight wedge on outer 45° chamfers.
 */
export function buildCenterlineOffsetPass(
  centerline: Point[],
  offset: number,
  arcStep: number,
  closed: boolean,
): Point[] {
  const n = centerline.length;
  if (n < 2 || Math.abs(offset) < 1e-12) {
    return centerline.map(([x, y]) => [x, y] as Point);
  }

  const pass: Point[] = [];
  const edgeCount = closed ? n : n - 1;

  for (let edgeIndex = 0; edgeIndex < edgeCount; edgeIndex += 1) {
    const a = centerline[edgeIndex];
    const b = centerline[(edgeIndex + 1) % n];
    const seg = offsetEdgeLine(a, b, offset);

    if (edgeIndex === 0) {
      pass.push(seg.start);
    } else {
      const prev = centerline[edgeIndex - 1];
      const vertex = centerline[edgeIndex];
      appendPoints(pass, vertexJoinPoints(prev, vertex, b, offset, arcStep));
    }

    appendPoints(pass, resampleSegment(seg.start, seg.end, arcStep).slice(1));
  }

  if (closed) {
    const prev = centerline[n - 1];
    const vertex = centerline[0];
    const next = centerline[1];
    appendPoints(pass, vertexJoinPoints(prev, vertex, next, offset, arcStep));
  }

  return pass;
}

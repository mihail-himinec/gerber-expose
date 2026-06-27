import type { Point } from "./extractGeometry";

export function resampleSegment(a: Point, b: Point, step: number): Point[] {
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

export function vertexTurnCross(prev: Point, vertex: Point, next: Point): number {
  const ax = vertex[0] - prev[0];
  const ay = vertex[1] - prev[1];
  const bx = next[0] - vertex[0];
  const by = next[1] - vertex[1];
  return ax * by - ay * bx;
}

export function isOuterCornerForOffset(cross: number, offset: number): boolean {
  return offset > 0 ? cross < 0 : cross > 0;
}

/** 45° Gerber chamfer between segment directions. */
export function isChamferVertex(prev: Point, vertex: Point, next: Point): boolean {
  const inDx = vertex[0] - prev[0];
  const inDy = vertex[1] - prev[1];
  const outDx = next[0] - vertex[0];
  const outDy = next[1] - vertex[1];
  const inLen = Math.hypot(inDx, inDy);
  const outLen = Math.hypot(outDx, outDy);
  if (inLen < 1e-12 || outLen < 1e-12) {
    return false;
  }

  const dot = Math.max(
    -1,
    Math.min(1, (inDx / inLen) * (outDx / outLen) + (inDy / inLen) * (outDy / outLen)),
  );
  const angle = Math.acos(dot);
  return Math.abs(angle - Math.PI / 4) < 0.15;
}

export function offsetEdgeLine(a: Point, b: Point, offset: number): { start: Point; end: Point } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-12) {
    return { start: [a[0], a[1]], end: [b[0], b[1]] };
  }

  const side = offset > 0 ? 1 : -1;
  const d = Math.abs(offset);
  const nx = (-dy / len) * side;
  const ny = (dx / len) * side;
  return {
    start: [a[0] + nx * d, a[1] + ny * d],
    end: [b[0] + nx * d, b[1] + ny * d],
  };
}

export function chamferOffsetPoints(
  prev: Point,
  vertex: Point,
  next: Point,
  offset: number,
): { incoming: Point; outgoing: Point } {
  return {
    incoming: offsetEdgeLine(prev, vertex, offset).end,
    outgoing: offsetEdgeLine(vertex, next, offset).start,
  };
}

export function splitCenterlineAtChamfers(
  centerline: Point[],
  skipVertex?: (vertex: Point) => boolean,
): Point[][] {
  if (centerline.length < 3) {
    return [centerline];
  }

  const chamferIndices: number[] = [];
  for (let i = 1; i < centerline.length - 1; i += 1) {
    if (skipVertex?.(centerline[i])) {
      continue;
    }
    if (isChamferVertex(centerline[i - 1], centerline[i], centerline[i + 1])) {
      chamferIndices.push(i);
    }
  }

  if (chamferIndices.length === 0) {
    return [centerline];
  }

  const segments: Point[][] = [];
  let start = 0;
  for (const chamferIndex of chamferIndices) {
    segments.push(centerline.slice(start, chamferIndex + 1));
    start = chamferIndex;
  }
  segments.push(centerline.slice(start));
  return segments.filter((segment) => segment.length >= 2);
}

export function isColinearSegment(segment: Point[]): boolean {
  if (segment.length <= 2) {
    return true;
  }

  const dx0 = segment[1][0] - segment[0][0];
  const dy0 = segment[1][1] - segment[0][1];
  for (let i = 2; i < segment.length; i += 1) {
    const cross =
      dx0 * (segment[i][1] - segment[0][1]) - dy0 * (segment[i][0] - segment[0][0]);
    if (Math.abs(cross) > 1e-10) {
      return false;
    }
  }
  return true;
}

type MacroEdgeKind = "H" | "V" | "D";

function classifyMacroEdge(a: Point, b: Point): MacroEdgeKind {
  const dx = Math.abs(b[0] - a[0]);
  const dy = Math.abs(b[1] - a[1]);
  if (dx > dy * 3) {
    return "H";
  }
  if (dy > dx * 3) {
    return "V";
  }
  return "D";
}

function edgeLength(a: Point, b: Point): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

/**
 * Split at entry/exit of long horizontal or vertical macro runs (not every 45° stair-step).
 * Gerber rounded corners expand into many short chamfer edges; splitting at each one
 * produces single-edge legs and hundreds of disconnected toolpaths.
 */
export function splitCenterlineAtMacroLegs(
  centerline: Point[],
  minRunLength: number,
  skipVertex?: (vertex: Point) => boolean,
): Point[][] {
  const n = centerline.length;
  if (n < 3 || minRunLength <= 0) {
    return [centerline];
  }

  const splitIndices = new Set<number>();
  for (let edgeIndex = 0; edgeIndex < n - 1; ) {
    const kind = classifyMacroEdge(centerline[edgeIndex], centerline[edgeIndex + 1]);
    if (kind === "D") {
      edgeIndex += 1;
      continue;
    }

    let runEnd = edgeIndex;
    let runLength = 0;
    while (runEnd < n - 1 && classifyMacroEdge(centerline[runEnd], centerline[runEnd + 1]) === kind) {
      runLength += edgeLength(centerline[runEnd], centerline[runEnd + 1]);
      runEnd += 1;
    }

    if (runLength >= minRunLength) {
      const entry = edgeIndex;
      const exit = runEnd;
      if (entry > 0 && !skipVertex?.(centerline[entry])) {
        splitIndices.add(entry);
      }
      if (exit < n - 1 && !skipVertex?.(centerline[exit])) {
        splitIndices.add(exit);
      }
    }

    edgeIndex = runEnd;
  }

  if (splitIndices.size === 0) {
    return [centerline];
  }

  const ordered = [...splitIndices].sort((a, b) => a - b);
  const segments: Point[][] = [];
  let start = 0;
  for (const splitIndex of ordered) {
    if (splitIndex <= start) {
      continue;
    }
    segments.push(centerline.slice(start, splitIndex + 1));
    start = splitIndex;
  }
  segments.push(centerline.slice(start));
  return segments.filter((segment) => segment.length >= 2);
}

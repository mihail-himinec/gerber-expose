import type { EngraveChain } from "../cam/serpentine";

export interface EngraveSegment {
  from: [number, number];
  to: [number, number];
  length: number;
  lineCap: CanvasLineCap;
}

export interface IndexedEngraveSegment extends EngraveSegment {
  start: number;
  end: number;
}

export interface EngravePathIndex {
  totalLength: number;
  segments: IndexedEngraveSegment[];
}

export interface EngraveChainRange {
  chainIndex: number;
  kind: EngraveChain["kind"];
  start: number;
  end: number;
  length: number;
  chain: EngraveChain;
}

function isClosedRing(points: [number, number][]): boolean {
  if (points.length < 3) {
    return false;
  }
  const [fx, fy] = points[0];
  const [lx, ly] = points[points.length - 1];
  return Math.hypot(fx - lx, fy - ly) < 1e-6;
}

/** Walk engrave segments in execution order — matches canvas stroke order. */
export function* iterEngraveSegments(chains: EngraveChain[]): Generator<EngraveSegment> {
  for (const chain of chains) {
    const { points } = chain;
    if (points.length < 2) {
      continue;
    }

    const closed = isClosedRing(points);
    const count = closed ? points.length - 1 : points.length;
    const lineCap: CanvasLineCap = closed ? "butt" : "round";

    for (let i = 1; i < count; i += 1) {
      const from = points[i - 1];
      const to = points[i];
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
      if (length >= 1e-12) {
        yield { from, to, length, lineCap };
      }
    }

    if (closed) {
      const from = points[count - 1];
      const to = points[0];
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
      if (length >= 1e-12) {
        yield { from, to, length, lineCap };
      }
    }
  }
}

export function buildEngravePathIndex(chains: EngraveChain[]): EngravePathIndex {
  const segments: IndexedEngraveSegment[] = [];
  let start = 0;
  for (const segment of iterEngraveSegments(chains)) {
    segments.push({ ...segment, start, end: start + segment.length });
    start += segment.length;
  }
  return { totalLength: start, segments };
}

/** Per-chain distance ranges along the same index as `buildEngravePathIndex`. */
export function buildEngraveChainRanges(chains: EngraveChain[]): EngraveChainRange[] {
  const ranges: EngraveChainRange[] = [];
  let start = 0;
  chains.forEach((chain, chainIndex) => {
    let length = 0;
    for (const segment of iterEngraveSegments([chain])) {
      length += segment.length;
    }
    if (length <= 1e-12) {
      return;
    }
    ranges.push({
      chainIndex,
      kind: chain.kind,
      start,
      end: start + length,
      length,
      chain,
    });
    start += length;
  });
  return ranges;
}

export function engravePathLength(chains: EngraveChain[]): number {
  return buildEngravePathIndex(chains).totalLength;
}

function lerpPoint(
  from: [number, number],
  to: [number, number],
  t: number,
): [number, number] {
  return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
}

function findSegmentAt(index: EngravePathIndex, distance: number): number {
  if (index.segments.length === 0) {
    return 0;
  }

  let lo = 0;
  let hi = index.segments.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (index.segments[mid].end <= distance) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

export function pointAtDistance(
  index: EngravePathIndex,
  distance: number,
): [number, number] | null {
  if (index.segments.length === 0) {
    return null;
  }
  if (distance <= 0) {
    return index.segments[0].from;
  }
  if (distance >= index.totalLength) {
    return index.segments[index.segments.length - 1].to;
  }

  const segment = index.segments[findSegmentAt(index, distance)];
  const t = segment.length > 0 ? (distance - segment.start) / segment.length : 0;
  return lerpPoint(segment.from, segment.to, t);
}

export function forEachEngraveRange(
  index: EngravePathIndex,
  startDistance: number,
  endDistance: number,
  startHint: number,
  draw: (from: [number, number], to: [number, number], lineCap: CanvasLineCap) => void,
): number {
  if (endDistance <= startDistance || index.segments.length === 0) {
    return startHint;
  }

  let i = Math.min(Math.max(0, startHint), index.segments.length - 1);
  while (i > 0 && index.segments[i].start > startDistance) {
    i -= 1;
  }
  while (i < index.segments.length && index.segments[i].end <= startDistance) {
    i += 1;
  }

  for (; i < index.segments.length; i += 1) {
    const segment = index.segments[i];
    if (segment.start >= endDistance) {
      break;
    }

    const t0 =
      segment.length > 0 ? Math.max(0, (startDistance - segment.start) / segment.length) : 0;
    const t1 =
      segment.length > 0 ? Math.min(1, (endDistance - segment.start) / segment.length) : 1;
    draw(
      lerpPoint(segment.from, segment.to, t0),
      lerpPoint(segment.from, segment.to, t1),
      segment.lineCap,
    );
  }

  return i;
}

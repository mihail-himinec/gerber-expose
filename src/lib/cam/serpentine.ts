import type { HatchSegment } from "./hatch";
import type { Point } from "./extractGeometry";
import { maxScanlineIntervalCount } from "./polygonTopology";

export interface EngraveChain {
  points: [number, number][];
  /**
   * Source element type — used to style CAM preview.
   * - `trace`/`pad`/`pour`: exposure geometry.
   * - `bore`: a drilled hole (rendered as a filled disc).
   * - `path`: a milling toolpath — the tool-center trajectory (stroked with the
   *   tool diameter so the swept circle is visible).
   */
  kind?: "trace" | "pad" | "pour" | "bore" | "path";
}

function roundY(y: number, pitch: number): number {
  return Math.round(y / pitch) * pitch;
}

/** Re-order hatch lines in a boustrophedon (serpentine) pattern. */
export function serpentineOrder(segments: HatchSegment[], pitch: number): HatchSegment[] {
  if (segments.length === 0) {
    return [];
  }

  const byRow = new Map<number, HatchSegment[]>();

  for (const segment of segments) {
    const key = roundY(segment.y1, pitch);
    const row = byRow.get(key) ?? [];
    row.push(segment);
    byRow.set(key, row);
  }

  const rowKeys = [...byRow.keys()].sort((a, b) => a - b);
  const ordered: HatchSegment[] = [];

  for (let rowIndex = 0; rowIndex < rowKeys.length; rowIndex += 1) {
    const reverse = rowIndex % 2 === 1;
    let row = byRow.get(rowKeys[rowIndex]) ?? [];
    row = [...row].sort((a, b) => a.x1 - b.x1);

    if (reverse) {
      row = row
        .map((segment) => ({
          x1: segment.x2,
          y1: segment.y1,
          x2: segment.x1,
          y2: segment.y2,
        }))
        .reverse();
    }

    ordered.push(...row);
  }

  return ordered;
}

function clusterRowSegments(segments: HatchSegment[], gapTol: number): HatchSegment[][] {
  if (segments.length === 0) {
    return [];
  }

  const normalized = segments
    .map((segment) =>
      segment.x1 <= segment.x2
        ? segment
        : { x1: segment.x2, y1: segment.y1, x2: segment.x1, y2: segment.y2 },
    )
    .sort((a, b) => a.x1 - b.x1);

  const clusters: HatchSegment[][] = [[normalized[0]]];

  for (let i = 1; i < normalized.length; i += 1) {
    const prev = clusters[clusters.length - 1];
    const last = prev[prev.length - 1];
    const next = normalized[i];
    if (next.x1 - last.x2 <= gapTol) {
      prev.push(next);
    } else {
      clusters.push([next]);
    }
  }

  return clusters;
}


function xRangesOverlap(a: HatchSegment[], b: HatchSegment[], margin: number): boolean {
  const ax1 = Math.min(a[0].x1, a[a.length - 1].x2);
  const ax2 = Math.max(a[0].x1, a[a.length - 1].x2);
  const bx1 = Math.min(b[0].x1, b[b.length - 1].x2);
  const bx2 = Math.max(b[0].x1, b[b.length - 1].x2);
  return ax1 - margin <= bx2 && bx1 - margin <= ax2;
}

/** Merge scanlines into serpentine chains; never engrave through voids on concave regions. */
export function buildSerpentineChains(
  segments: HatchSegment[],
  pitch: number,
  bridgeGap?: number,
  fillPolygon?: Point[],
): { chains: EngraveChain[]; travelSegments: HatchSegment[] } {
  const ordered = serpentineOrder(segments, pitch);
  if (ordered.length === 0) {
    return { chains: [], travelSegments: [] };
  }

  const gapTol = Math.max(bridgeGap ?? pitch * 0.5, pitch * 0.05, 0.0005);
  const yTol = Math.max(pitch * 0.01, 0.0001);
  const simplyConnected =
    fillPolygon && fillPolygon.length >= 3 && maxScanlineIntervalCount(fillPolygon, pitch) <= 1;
  const rowConnectX = simplyConnected
    ? Math.max(bridgeGap ?? pitch, pitch * 2, gapTol)
    : Math.max(pitch * 0.35, gapTol * 0.5);

  const byRow = new Map<number, HatchSegment[]>();
  for (const segment of ordered) {
    const key = roundY(segment.y1, pitch);
    const row = byRow.get(key) ?? [];
    row.push(segment);
    byRow.set(key, row);
  }

  const rowKeys = [...byRow.keys()].sort((a, b) => a - b);
  const rowClusters = rowKeys.map((key) => clusterRowSegments(byRow.get(key) ?? [], gapTol));

  const chains: EngraveChain[] = [];
  const travelSegments: HatchSegment[] = [];
  let current: [number, number][] = [];
  let activeCluster: HatchSegment[] | null = null;

  const flush = (): void => {
    if (current.length >= 2) {
      chains.push({ points: current });
    }
    current = [];
    activeCluster = null;
  };

  const addTravel = (from: [number, number], to: [number, number]): void => {
    if (Math.hypot(to[0] - from[0], to[1] - from[1]) >= 1e-6) {
      travelSegments.push({ x1: from[0], y1: from[1], x2: to[0], y2: to[1] });
    }
  };

  for (let rowIndex = 0; rowIndex < rowClusters.length; rowIndex += 1) {
    const clusters = rowClusters[rowIndex];

    for (const cluster of clusters) {
      for (const segment of cluster) {
        const start: [number, number] = [segment.x1, segment.y1];
        const end: [number, number] = [segment.x2, segment.y2];

        if (current.length === 0) {
          current.push(start, end);
          activeCluster = cluster;
          continue;
        }

        const last = current[current.length - 1];
        const sameRow = Math.abs(last[1] - start[1]) <= yTol;
        const gap = Math.hypot(last[0] - start[0], last[1] - start[1]);
        const rowStep = Math.abs(start[1] - last[1]);
        const sameCluster = activeCluster === cluster;
        const overlappingCluster =
          activeCluster !== null &&
          cluster !== activeCluster &&
          xRangesOverlap(activeCluster, cluster, rowConnectX);
        const adjacentRow =
          simplyConnected &&
          !sameRow &&
          Math.abs(rowStep - pitch) <= pitch * 0.35;
        const serpentineJoin =
          simplyConnected &&
          !sameRow &&
          adjacentRow &&
          (sameCluster ||
            overlappingCluster ||
            Math.abs(last[0] - start[0]) <= rowConnectX);

        if (sameRow && sameCluster && gap <= gapTol) {
          current.push(end);
        } else if (serpentineJoin) {
          current.push(start, end);
          activeCluster = cluster;
        } else {
          addTravel(last, start);
          flush();
          current.push(start, end);
          activeCluster = cluster;
        }
      }
    }
  }

  flush();
  return { chains, travelSegments };
}

export function countEngraveLines(chains: EngraveChain[]): number {
  return chains.reduce((sum, chain) => sum + Math.max(0, chain.points.length - 1), 0);
}

/** @deprecated Use buildSerpentineChains */
export function segmentsToEngraveChains(
  segments: HatchSegment[],
  pitch: number,
  bridgeGap?: number,
  fillPolygon?: Point[],
): EngraveChain[] {
  return buildSerpentineChains(segments, pitch, bridgeGap, fillPolygon).chains;
}

import type { HatchSegment } from "./hatch";
import type { EngraveChain } from "./serpentine";

function chainStart(chain: EngraveChain): [number, number] {
  return chain.points[0];
}

function chainEnd(chain: EngraveChain): [number, number] {
  return chain.points[chain.points.length - 1];
}

/** Visit mask islands in NN order; ring order inside each island is preserved. */
export function orderComponentGroupsNearestNeighbor(groups: EngraveChain[][]): {
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
} {
  const valid = groups.filter((group) => group.some((chain) => chain.points.length >= 2));
  if (valid.length === 0) {
    return { chains: [], travelSegments: [] };
  }
  if (valid.length === 1) {
    return { chains: [...valid[0]], travelSegments: [] };
  }

  const remaining = valid.map((group) => group.filter((chain) => chain.points.length >= 2));
  const travelSegments: HatchSegment[] = [];
  const ordered: EngraveChain[][] = [remaining.shift()!];

  while (remaining.length > 0) {
    const lastPoint = chainEnd(ordered[ordered.length - 1][ordered[ordered.length - 1].length - 1]);
    let bestIndex = 0;
    let bestDistance = Infinity;

    for (let i = 0; i < remaining.length; i += 1) {
      const start = chainStart(remaining[i][0]);
      const distance = Math.hypot(start[0] - lastPoint[0], start[1] - lastPoint[1]);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = i;
      }
    }

    const nextGroup = remaining.splice(bestIndex, 1)[0];
    const nextStart = chainStart(nextGroup[0]);
    if (Math.hypot(nextStart[0] - lastPoint[0], nextStart[1] - lastPoint[1]) >= 1e-6) {
      travelSegments.push({
        x1: lastPoint[0],
        y1: lastPoint[1],
        x2: nextStart[0],
        y2: nextStart[1],
      });
    }
    ordered.push(nextGroup);
  }

  return { chains: ordered.flat(), travelSegments };
}

/** FlatCAM-style: visit islands in nearest-neighbor order to shorten G0 travel. */
export function orderChainsNearestNeighbor(chains: EngraveChain[]): {
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
} {
  if (chains.length <= 1) {
    return { chains: [...chains], travelSegments: [] };
  }

  const remaining = chains.filter((chain) => chain.points.length >= 2);
  if (remaining.length === 0) {
    return { chains: [], travelSegments: [] };
  }

  const ordered: EngraveChain[] = [remaining.shift()!];
  const travelSegments: HatchSegment[] = [];

  while (remaining.length > 0) {
    const lastPoint = chainEnd(ordered[ordered.length - 1]);
    let bestIndex = 0;
    let bestDistance = Infinity;

    for (let i = 0; i < remaining.length; i += 1) {
      const start = chainStart(remaining[i]);
      const distance = Math.hypot(start[0] - lastPoint[0], start[1] - lastPoint[1]);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = i;
      }
    }

    const next = remaining.splice(bestIndex, 1)[0];
    const nextStart = chainStart(next);
    if (Math.hypot(nextStart[0] - lastPoint[0], nextStart[1] - lastPoint[1]) >= 1e-6) {
      travelSegments.push({
        x1: lastPoint[0],
        y1: lastPoint[1],
        x2: nextStart[0],
        y2: nextStart[1],
      });
    }
    ordered.push(next);
  }

  return { chains: ordered, travelSegments };
}

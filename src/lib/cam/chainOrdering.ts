import { clipperKernel } from "./clipperKernel";
import type { HatchSegment } from "./hatch";
import type { EngraveChain } from "./serpentine";

const CHAIN_KIND_CODE = {
  trace: 0,
  pad: 1,
  pour: 2,
  bore: 3,
  path: 4,
} as const;

const CHAIN_KIND_BY_CODE = ["trace", "pad", "pour", "bore", "path"] as const;

function orderGroupsInKernel(groups: EngraveChain[][]): {
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
} | null {
  const api = clipperKernel();
  if (!api || groups.length === 0) {
    return null;
  }

  let verts = 0;
  let chainCount = 0;
  for (const group of groups) {
    chainCount += group.length;
    for (const chain of group) {
      verts += chain.points.length;
    }
  }
  const coords = new Float64Array(verts * 2);
  const lengths = new Uint32Array(chainCount);
  const kinds = new Uint8Array(chainCount);
  const groupCounts = new Uint32Array(groups.length);
  let cursor = 0;
  let chainIndex = 0;
  for (let groupIndex = 0; groupIndex < groups.length; groupIndex += 1) {
    const group = groups[groupIndex];
    groupCounts[groupIndex] = group.length;
    for (const chain of group) {
      lengths[chainIndex] = chain.points.length;
      kinds[chainIndex] = chain.kind ? CHAIN_KIND_CODE[chain.kind] : 255;
      chainIndex += 1;
      for (const [x, y] of chain.points) {
        coords[cursor] = x;
        coords[cursor + 1] = y;
        cursor += 2;
      }
    }
  }

  const out = api.orderGroups(coords, lengths, groupCounts, kinds);
  try {
    const flat = out.takeChainCoords();
    const outLengths = out.takeChainLengths();
    const outKinds = out.takeChainKinds();
    const travelFlat = out.takeTravelCoords();
    const chains: EngraveChain[] = [];
    let pointCursor = 0;
    for (let i = 0; i < outLengths.length; i += 1) {
      const count = outLengths[i];
      const points: [number, number][] = new Array(count);
      for (let k = 0; k < count; k += 1) {
        points[k] = [flat[pointCursor], flat[pointCursor + 1]];
        pointCursor += 2;
      }
      const kindCode = outKinds[i];
      const kind = CHAIN_KIND_BY_CODE[kindCode];
      chains.push(kind ? { points, kind } : { points });
    }
    const travelSegments: HatchSegment[] = [];
    for (let i = 0; i + 3 < travelFlat.length; i += 4) {
      travelSegments.push({
        x1: travelFlat[i],
        y1: travelFlat[i + 1],
        x2: travelFlat[i + 2],
        y2: travelFlat[i + 3],
      });
    }
    return { chains, travelSegments };
  } finally {
    out.free();
  }
}

/**
 * Visit component groups in nearest-neighbor order through the board kernel.
 * Without wasm, groups stay in input order (no JS NN rewrite).
 */
export function orderComponentGroupsNearestNeighbor(groups: EngraveChain[][]): {
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
} {
  if (groups.length === 0) {
    return { chains: [], travelSegments: [] };
  }
  return (
    orderGroupsInKernel(groups) ?? {
      chains: groups.flatMap((group) => group.filter((chain) => chain.points.length >= 2)),
      travelSegments: [],
    }
  );
}

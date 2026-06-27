import type { HatchSegment } from "./hatch";
import type { EngraveChain } from "./serpentine";

export interface ExposureToolpath {
  chains: EngraveChain[];
  engraveSegments: HatchSegment[];
  travelSegments: HatchSegment[];
}

export function toolpathToSegments(chains: EngraveChain[]): ExposureToolpath {
  const engraveSegments: HatchSegment[] = [];
  const travelSegments: HatchSegment[] = [];

  for (const chain of chains) {
    for (let i = 1; i < chain.points.length; i += 1) {
      const [x1, y1] = chain.points[i - 1];
      const [x2, y2] = chain.points[i];
      engraveSegments.push({ x1, y1, x2, y2 });
    }
  }

  for (let i = 1; i < chains.length; i += 1) {
    const prev = chains[i - 1].points;
    const next = chains[i].points;
    if (prev.length === 0 || next.length === 0) {
      continue;
    }
    const [x1, y1] = prev[prev.length - 1];
    const [x2, y2] = next[0];
    if (Math.hypot(x2 - x1, y2 - y1) >= 0.0001) {
      travelSegments.push({ x1, y1, x2, y2 });
    }
  }

  return { chains, engraveSegments, travelSegments };
}

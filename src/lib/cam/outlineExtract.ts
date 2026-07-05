import type { PlotResult } from "@tracespace/core";

import { flattenOutlineLayer } from "../layer";
import type { Point } from "./extractGeometry";

export interface OutlineLoop {
  centerline: Point[];
  strokeWidth: number;
  area: number;
}

function signedArea(polygon: Point[]): number {
  let sum = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const [x1, y1] = polygon[i];
    const [x2, y2] = polygon[(i + 1) % polygon.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

/** Closed board-outline loops (plot coords, CCW) from the outline layer. */
export function extractOutlineLoops(plotResult: PlotResult, layerId: string): OutlineLoop[] {
  const tree = plotResult.plotTreesById[layerId];
  if (!tree) {
    return [];
  }

  const flat = flattenOutlineLayer(tree);
  const candidates: OutlineLoop[] = [];

  for (const island of flat.islands) {
    const strokeWidth = Math.max(island.strokeWidth ?? 0.01, 0.01);
    for (const contour of island.contours) {
      if (contour.length < 3) {
        continue;
      }
      const area = Math.abs(signedArea(contour));
      if (area < 1e-9) {
        continue;
      }
      candidates.push({
        centerline: signedArea(contour) < 0 ? [...contour].reverse() : contour,
        strokeWidth,
        area,
      });
    }
  }

  if (candidates.length === 0) {
    return [];
  }

  // Drop tiny loops (mounting-hole circles, fiducials) — keep real board outlines.
  const maxArea = candidates.reduce((max, item) => Math.max(max, item.area), 0);
  return candidates.filter((item) => item.area >= maxArea * 0.05);
}

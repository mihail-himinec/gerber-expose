import type { ImageTree } from "@tracespace/plotter";

import {
  extractLayerPolygonsFromPlot,
  plotPolygonsToSvg,
  type Point,
} from "./extractGeometry";
import { isComplexFillRegion } from "./polygonTopology";
import { decomposeRegionAtNecks } from "./regionDecompose";

export interface ExposureGeometry {
  /** Plot coordinates — used for G-code (Y-up, Gerber/plot space). */
  plotPolygons: Point[][];
  /** SVG display coordinates — used for hatch preview overlay. */
  svgPolygons: Point[][];
}

/**
 * One island per plot graphic — no union. Concave pours split at necks only
 * (still one Gerber object, not merged with neighbors).
 */
export function buildExposureIslands(rawPolygons: Point[][], pitch: number): Point[][] {
  const islands: Point[][] = [];

  for (const polygon of rawPolygons) {
    if (polygon.length < 3) {
      continue;
    }
    if (isComplexFillRegion(polygon, pitch)) {
      islands.push(...decomposeRegionAtNecks(polygon, pitch));
    } else {
      islands.push(polygon);
    }
  }

  return islands;
}

export function extractExposureGeometry(tree: ImageTree, pitch: number): ExposureGeometry {
  const raw = extractLayerPolygonsFromPlot(tree);
  const plotPolygons = buildExposureIslands(raw, pitch);
  return {
    plotPolygons,
    svgPolygons: plotPolygonsToSvg(plotPolygons),
  };
}

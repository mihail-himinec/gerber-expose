import type { ImageTree } from "@tracespace/plotter";

import { cleanMergedPolygons } from "./clipperGeom";
import {
  extractLayerPolygonsFromPlot,
  plotPolygonsToSvg,
  type Point,
} from "./extractGeometry";
import { decomposeAllRegions } from "./regionDecompose";

export interface ExposureGeometry {
  /** Plot coordinates — used for G-code (Y-up, Gerber/plot space). */
  plotPolygons: Point[][];
  /** SVG display coordinates — used for hatch preview overlay. */
  svgPolygons: Point[][];
}

/** Merge touching copper, heal micro-gaps, split at narrow necks for safe fill. */
export function buildExposureRegions(rawPolygons: Point[][], pitch: number): Point[][] {
  const merged = cleanMergedPolygons(rawPolygons);
  return decomposeAllRegions(merged, pitch);
}

export function extractExposureGeometry(tree: ImageTree, pitch: number): ExposureGeometry {
  const raw = extractLayerPolygonsFromPlot(tree);
  const plotPolygons = buildExposureRegions(raw, pitch);
  return {
    plotPolygons,
    svgPolygons: plotPolygonsToSvg(plotPolygons),
  };
}

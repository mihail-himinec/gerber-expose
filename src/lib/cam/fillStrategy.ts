import { polygonArea as clipperPolygonArea } from "./clipperGeom";
import type { Point } from "./extractGeometry";
import { polygonMinDimension } from "./extractGeometry";
import { maxScanlineIntervalCount } from "./polygonTopology";

export type FillStrategy = "concentric" | "raster" | "vector";

/** Pick fill method per merged copper island — compact pours vs elongated traces. */
export function resolveRegionStrategy(
  polygon: Point[],
  globalStrategy: "auto" | FillStrategy,
  pitch: number,
): FillStrategy {
  if (globalStrategy !== "auto") {
    return globalStrategy;
  }

  const area = clipperPolygonArea(polygon);
  const minDim = polygonMinDimension(polygon);
  const minArea = pitch * pitch * 4;

  if (area < minArea || minDim < pitch * 1.2) {
    return "raster";
  }

  // Multi-lobe / forked pours — safe raster with polygon guard in serpentine.
  // Do not use hasConcaveVertices: tessellated arcs on plot-tree polygons false-positive.
  if (maxScanlineIntervalCount(polygon, pitch) > 1) {
    return "raster";
  }

  return "concentric";
}

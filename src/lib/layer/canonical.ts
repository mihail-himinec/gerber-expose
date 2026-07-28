import type { FlattenedLayer } from "./types";
import type { RenderFillRegion } from "../cam/extractRenderGeometry";

/**
 * Canonical fill regions from FlattenedLayer — single source for hatch / offset / clear.
 * Contours stay in plot/Gerber coordinates (Y-up).
 */
export function canonicalRegionsFromFlattened(flattened: FlattenedLayer): RenderFillRegion[] {
  return flattened.islands.map((island) => ({
    contours: island.contours,
    evenOdd: island.evenOdd,
    strokeFootprint: island.source === "trace",
  }));
}

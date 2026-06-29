import type { GerberTree } from "@tracespace/parser";
import type { ImageTree } from "@tracespace/plotter";

import { extractExposureElements } from "../cam/exposureElements";
import { flattenPolarityPour, parseTreeUsesClearPolarity } from "./polarity";
import type { LayerModel } from "./types";

/** parse(Gerber) + plot → typed layer model (no SVG). */
export function buildLayerModel(
  layerId: string,
  parseTree: GerberTree,
  plotTree: ImageTree,
  pitch: number,
): LayerModel {
  const usesClear = parseTreeUsesClearPolarity(parseTree);
  const composedPour = usesClear ? flattenPolarityPour(parseTree, plotTree) : null;

  return {
    layerId,
    parseTree,
    plotTree,
    elements: extractExposureElements(plotTree, pitch),
    polarity: { usesClear, composedPour },
  };
}

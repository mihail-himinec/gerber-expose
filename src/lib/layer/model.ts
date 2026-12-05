import type { GerberTree } from "../gerber/own/parseTypes";
import type { ImageTree } from "../gerber/own/plotTypes";

import { extractExposureElements } from "../cam/exposureElements";
import { parseTreeUsesClearPolarity } from "./polarity";
import type { LayerModel } from "./types";

/** parse(Gerber) + plot → typed layer model (no SVG). */
export function buildLayerModel(
  layerId: string,
  parseTree: GerberTree,
  plotTree: ImageTree,
  pitch: number,
): LayerModel {
  return {
    layerId,
    parseTree,
    plotTree,
    elements: extractExposureElements(plotTree, pitch),
    polarity: {
      usesClear: parseTreeUsesClearPolarity(parseTree),
      composedPour: null,
    },
  };
}

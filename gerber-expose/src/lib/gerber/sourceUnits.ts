import type { PlotResult } from "@tracespace/core";

import { MM_PER_INCH } from "../viewer/units";

export type SourceUnits = "mm" | "in";

export function detectSourceUnits(plotResult: PlotResult): SourceUnits {
  for (const layer of plotResult.layers) {
    const tree = plotResult.plotTreesById[layer.id];
    if (tree?.units === "in" || tree?.units === "mm") {
      return tree.units;
    }
  }
  return "mm";
}

export function viewBoxToMm(
  viewBox: [number, number, number, number],
  sourceUnits: SourceUnits,
): [number, number, number, number] {
  if (sourceUnits === "mm") {
    return viewBox;
  }
  const factor = MM_PER_INCH;
  return [
    viewBox[0] * factor,
    viewBox[1] * factor,
    viewBox[2] * factor,
    viewBox[3] * factor,
  ];
}

import { buildLayerModel, flattenLayerModel, flattenOutlineLayer } from "../layer";
import type { FlattenedLayer } from "../layer";
import { mmToSourceUnits } from "./sourceUnits";
import type { GerberProject, Layer } from "./types";
import type { PlotResult, ReadResult } from "@tracespace/core";

/** Build flattened geometry cache for canvas viewer + CAM (plot coords). */
export function buildFlattenedLayersById(
  readResult: ReadResult,
  plotResult: PlotResult,
  sourceUnits: GerberProject["sourceUnits"],
): Record<string, FlattenedLayer> {
  const displayPitch = mmToSourceUnits(0.02, sourceUnits);
  const cache: Record<string, FlattenedLayer> = {};

  for (const layer of readResult.layers) {
    const parseTree = readResult.parseTreesById[layer.id];
    const plotTree = plotResult.plotTreesById[layer.id];
    if (!parseTree || !plotTree) {
      continue;
    }

    if (layer.type === "outline") {
      cache[layer.id] = flattenOutlineLayer(plotTree);
      continue;
    }

    const model = buildLayerModel(layer.id, parseTree, plotTree, displayPitch);
    cache[layer.id] = flattenLayerModel(model, displayPitch);
  }

  return cache;
}

export type { Layer };

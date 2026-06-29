import type { GerberProject, Layer } from "../gerber/types";
import { isLayerVisibleForView } from "../gerber/composeBoard";
import { layerColor } from "../gerber/layerColors";
import type { BoardViewMode } from "./viewMode";
import type { FlattenedLayer } from "../layer";

export type LayerSide = Layer["side"];

export interface BoardLayerScene {
  id: string;
  type: string | null;
  side: LayerSide;
  /** Per-layer inspection color (used in "layers" view mode). */
  color: string;
  opacity: number;
  flattened: FlattenedLayer;
}

export interface BoardScene {
  viewBox: [number, number, number, number];
  viewMode: BoardViewMode;
  /** Visible layers with vector geometry (plot coords, Y-up). */
  layers: BoardLayerScene[];
}

/**
 * Build the vector board scene for the canvas renderer.
 *
 * Geometry comes from `flattenedLayersById` — the same polarity-resolved islands
 * (composedPour − clears, buffered traces, pads) the CAM pipeline consumes, so the
 * viewer matches what actually gets engraved.
 */
export function buildBoardScene(
  project: GerberProject,
  viewMode: BoardViewMode,
  visibleLayerIds: Set<string>,
  layerOpacities: Record<string, number> = {},
): BoardScene {
  const { viewBox, readResult, flattenedLayersById } = project;

  const layers: BoardLayerScene[] = [];
  for (const layer of readResult.layers) {
    if (!isLayerVisibleForView(layer, viewMode, visibleLayerIds)) {
      continue;
    }
    const flattened = flattenedLayersById[layer.id];
    if (!flattened || flattened.islands.length === 0) {
      continue;
    }
    layers.push({
      id: layer.id,
      type: layer.type,
      side: layer.side,
      color: layerColor(layer),
      opacity: (layerOpacities[layer.id] ?? 100) / 100,
      flattened,
    });
  }

  return { viewBox, viewMode, layers };
}

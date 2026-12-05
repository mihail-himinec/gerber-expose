import type { BoardViewMode } from "../viewer/viewMode";
import type { Layer } from "./types";

export function isLayerVisibleForView(
  layer: Layer,
  viewMode: BoardViewMode,
  visibleLayerIds: Set<string>,
): boolean {
  if (!visibleLayerIds.has(layer.id)) {
    return false;
  }
  if (viewMode === "layers") {
    return true;
  }
  if (layer.type === "drill" || layer.type === "outline") {
    return true;
  }
  if (viewMode === "top") {
    return layer.side === "top" || layer.side === "all" || layer.side === null;
  }
  return layer.side === "bottom" || layer.side === "all" || layer.side === null;
}

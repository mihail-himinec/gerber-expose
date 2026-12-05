/**
 * Artwork package surface — Gerber load/plot/flatten + board scene DTOs.
 *
 * CAM and Machine should import cross-boundary types from here (or `../cam`,
 * `../machine`) rather than deep paths under `gerber/` / `viewer/`.
 */

export type {
  GerberProject,
  Layer,
  PlotResult,
  ReadResult,
} from "../gerber/types";
export type { SourceUnits } from "../gerber/sourceUnits";
export { detectSourceUnits, mmToSourceUnits } from "../gerber/sourceUnits";
export { loadGerberFiles } from "../gerber/loadGerber";
export type { GerberLoadPhase } from "../gerber/loadGerber";
export {
  isDrillLayer,
  isGcodeLayer,
  isOutlineLayer,
  exposableLayers,
  millLayers,
} from "../gerber/exposureLayer";

export type { FlattenedLayer, LayerModel } from "../layer";
export {
  buildLayerModel,
  flattenLayerModel,
  flattenOutlineLayer,
  layerFlattenItems,
  canonicalRegionsFromFlattened,
} from "../layer";

export type { BoardScene, BoardLayerScene } from "../viewer/boardScene";
export { buildBoardScene } from "../viewer/boardScene";
export type { BoardViewMode } from "../viewer/viewMode";

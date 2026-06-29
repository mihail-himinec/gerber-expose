export { buildLayerModel } from "./model";
export { flattenLayer, flattenLayerModel, flattenOutlineLayer } from "./flatten";
export { flattenPolarityPour, parseTreeUsesClearPolarity } from "./polarity";
export { renderFlattenedLayerSvg } from "./render";
export type {
  FlattenedIsland,
  FlattenedLayer,
  LayerModel,
  LayerPolarity,
} from "./types";

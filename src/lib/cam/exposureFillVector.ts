import type { LayerModel } from "../layer";
import { buildLayerModel, canonicalRegionsFromFlattened, flattenLayerModel } from "../layer";

import type { ExposureFillResult } from "./exposureFill";
import {
  buildHatchFromFillRegions,
  type HatchExposureFillOptions,
} from "./exposureFillHatch";
import type { ExposureCamParams } from "./exposurePitch";

export { buildCamPlan, type CamPlan, type CamPlanOptions } from "./camPlan";

/** Re-export for scripts: model → flatten without full CamPlan. */
export function buildLayerModelFromTrees(
  layerId: string,
  parseTree: import("@tracespace/parser").GerberTree,
  plotTree: import("@tracespace/plotter").ImageTree,
  pitch: number,
): LayerModel {
  return buildLayerModel(layerId, parseTree, plotTree, pitch);
}

/**
 * Vector hatch via LayerModel pipeline (no SVG).
 * @deprecated Prefer buildCamPlan — kept for exposureFill wiring.
 */
export function buildVectorHatchExposureFill(
  plotTree: import("@tracespace/plotter").ImageTree,
  parseTree: import("@tracespace/parser").GerberTree | undefined,
  params: ExposureCamParams,
  options: HatchExposureFillOptions = {},
): ExposureFillResult {
  if (!parseTree) {
    throw new Error("Vector hatch requires parseTree — use buildCamPlan with LayerModel");
  }

  const model = buildLayerModel("", parseTree, plotTree, params.rowStep);
  const flattened = flattenLayerModel(model, params.rowStep);
  const regions = canonicalRegionsFromFlattened(flattened);
  return buildHatchFromFillRegions(regions, plotTree, params, options);
}

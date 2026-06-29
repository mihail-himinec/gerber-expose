import type { LayerModel } from "../layer";
import { buildLayerModel, flattenLayerModel } from "../layer";

import type { ExposureFillResult } from "./exposureFill";
import {
  buildHatchFromFillRegions,
  type HatchExposureFillOptions,
} from "./exposureFillHatch";
import type { RenderFillRegion } from "./extractRenderGeometry";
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

function flattenedToRegions(model: LayerModel, pitch: number): RenderFillRegion[] {
  const { islands } = flattenLayerModel(model, pitch);
  return islands.map((island) => ({
    contours: island.contours,
    evenOdd: island.evenOdd,
    strokeFootprint: false,
  }));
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
  const regions = flattenedToRegions(model, params.rowStep);
  return buildHatchFromFillRegions(regions, plotTree, params, options);
}

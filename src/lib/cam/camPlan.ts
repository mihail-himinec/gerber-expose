import type { LayerModel, FlattenedLayer } from "../layer";
import { flattenLayerModel } from "../layer";
import type { ExposureFillAlgorithm } from "./exposureAlgorithm";
import type { ExposureFillResult } from "./exposureFill";
import { buildHatchFromFillRegions } from "./exposureFillHatch";
import { buildOffsetExposureFill } from "./exposureFillOffset";
import type { RenderFillRegion } from "./extractRenderGeometry";
import type { ExposureCamParams } from "./exposurePitch";
import type { HatchSegment } from "./hatch";
import type { EngraveChain } from "./serpentine";
import {
  DEFAULT_TRACE_OFFSET_STRATEGY,
  type TraceOffsetStrategy,
} from "./traceOffsetStrategy";

export interface CamPlanOptions {
  margin?: number;
  algorithm?: ExposureFillAlgorithm;
  traceOffsetStrategy?: TraceOffsetStrategy;
  layerType?: string | null;
}

/** Vector toolpath plan — geometry + hatch/engrave chains. No SVG involved. */
export interface CamPlan {
  model: LayerModel;
  flattened: FlattenedLayer;
  fill: ExposureFillResult;
}

function flattenedToFillRegions(flattened: FlattenedLayer): RenderFillRegion[] {
  return flattened.islands.map((island) => ({
    contours: island.contours,
    evenOdd: island.evenOdd,
    strokeFootprint: false,
  }));
}

/**
 * LayerModel → flatten → hatch/offset → CamPlan.
 * Central CAM entry: parse/plot model in, G-code chains out.
 */
export function buildCamPlan(
  model: LayerModel,
  params: ExposureCamParams,
  options: CamPlanOptions = {},
): CamPlan {
  const margin = options.margin ?? 0;
  const algorithm = options.algorithm ?? "hatch";
  const flattened = flattenLayerModel(model, params.rowStep);

  let fill: ExposureFillResult;

  if (algorithm === "hatch") {
    const regions = flattenedToFillRegions(flattened);
    fill = buildHatchFromFillRegions(regions, model.plotTree, params, {
      margin,
      layerType: options.layerType,
    });
  } else {
    fill = buildOffsetExposureFill(
      model.plotTree,
      params,
      margin,
      options.traceOffsetStrategy ?? DEFAULT_TRACE_OFFSET_STRATEGY,
    );
  }

  return { model, flattened, fill };
}

export type { EngraveChain, HatchSegment };

import type { LayerModel, FlattenedLayer } from "../layer";
import { canonicalRegionsFromFlattened, flattenLayerModel } from "../layer";
import { buildClearFill, buildIsolationFill } from "./copperClear";
import type { ExposureFillAlgorithm } from "./exposureAlgorithm";
import type { ExposureFillResult } from "./exposureFill";
import { buildHatchFromFillRegions } from "./exposureFillHatch";
import { buildOffsetExposureFillV2 } from "./exposureFillOffset";
import type { Point } from "./extractGeometry";
import type { ExposureCamParams } from "./exposurePitch";
import { DEFAULT_PROCESS_MODE, type ProcessMode } from "./processMode";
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
  /** Laser process — engrave copper, isolate around it, or clear the negative. */
  processMode?: ProcessMode;
  /** Copper-clear border around the board (source units). */
  clearBorder?: number;
  /** Isolation pass count (concentric outward offsets). */
  isolationPasses?: number;
  /** Optional explicit board outline (source units, plot space) for clear mode. */
  boardOutline?: Point[][] | null;
}

/** Vector toolpath plan — geometry + hatch/engrave chains. No SVG involved. */
export interface CamPlan {
  model: LayerModel;
  flattened: FlattenedLayer;
  fill: ExposureFillResult;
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
  const processMode = options.processMode ?? DEFAULT_PROCESS_MODE;
  const flattened = flattenLayerModel(model, params.rowStep);

  let fill: ExposureFillResult;

  if (processMode === "clear") {
    fill = buildClearFill(flattened, model.plotTree, params, {
      margin,
      border: options.clearBorder ?? 0,
      boardOutline: options.boardOutline ?? null,
    });
  } else if (processMode === "isolation") {
    fill = buildIsolationFill(
      flattened,
      model.plotTree,
      params,
      options.isolationPasses ?? 4,
    );
  } else if (algorithm === "hatch") {
    const regions = canonicalRegionsFromFlattened(flattened);
    fill = buildHatchFromFillRegions(regions, model.plotTree, params, {
      margin,
      layerType: options.layerType,
    });
  } else {
    fill = buildOffsetExposureFillV2(
      model,
      flattened,
      params,
      margin,
      options.traceOffsetStrategy ?? DEFAULT_TRACE_OFFSET_STRATEGY,
      { layerType: options.layerType },
    );
  }

  return { model, flattened, fill };
}

export type { EngraveChain, HatchSegment };

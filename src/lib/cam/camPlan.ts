import type { LayerModel, FlattenedLayer } from "../layer";
import { flattenLayerModel, layerFlattenItems } from "../layer";
import { buildClearFill, buildIsolationFill } from "./copperClear";
import type { ExposureFillAlgorithm } from "./exposureAlgorithm";
import type { ExposureFillResult } from "./exposureFill";
import { buildHatchFromFlattenItems } from "./exposureFillHatch";
import { buildOffsetExposureFillV2 } from "./exposureFillOffset";
import type { Point } from "./extractGeometry";
import type { ExposureCamParams } from "./exposurePitch";
import { DEFAULT_PROCESS_MODE, type ProcessMode } from "./processMode";
import type { HatchSegment } from "./hatch";
import type { EngraveChain } from "./serpentine";

interface CamPlanOptions {
  margin?: number;
  algorithm?: ExposureFillAlgorithm;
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

const EMPTY_FLATTENED: FlattenedLayer = {
  islands: [],
  bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
};

/**
 * LayerModel → flatten → hatch/offset → CamPlan.
 * Default hatch/engrave uses one wasm `planOperation` (flatten+hatch).
 */
export function buildCamPlan(
  model: LayerModel,
  params: ExposureCamParams,
  options: CamPlanOptions = {},
): CamPlan {
  const margin = options.margin ?? 0;
  const algorithm = options.algorithm ?? "hatch";
  const processMode = options.processMode ?? DEFAULT_PROCESS_MODE;

  let flattened: FlattenedLayer;
  let fill: ExposureFillResult;

  if (processMode === "clear") {
    flattened = flattenLayerModel(model, params.rowStep);
    fill = buildClearFill(flattened, model.plotTree, params, {
      margin,
      border: options.clearBorder ?? 0,
      boardOutline: options.boardOutline ?? null,
    });
  } else if (processMode === "isolation") {
    flattened = flattenLayerModel(model, params.rowStep);
    fill = buildIsolationFill(
      flattened,
      model.plotTree,
      params,
      options.isolationPasses ?? 4,
    );
  } else if (algorithm === "hatch") {
    // One kernel round-trip: flatten items → hatch chains (no JS region packing).
    const items = layerFlattenItems(model, params.rowStep);
    fill = buildHatchFromFlattenItems(items, model.plotTree, params, {
      margin,
      layerType: options.layerType,
    });
    // Viewer flatten cache is built at load time; CAM hatch does not need islands here.
    flattened = EMPTY_FLATTENED;
  } else {
    flattened = flattenLayerModel(model, params.rowStep);
    fill = buildOffsetExposureFillV2(model, flattened, params, margin, {
      layerType: options.layerType,
    });
  }

  return { model, flattened, fill };
}

export type { EngraveChain, HatchSegment };

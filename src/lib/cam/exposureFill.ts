import type { ImageTree } from "@tracespace/plotter";
import type { Element } from "hast";

import {
  DEFAULT_EXPOSURE_FILL_ALGORITHM,
  type ExposureFillAlgorithm,
} from "./exposureAlgorithm";
import { buildHatchExposureFill } from "./exposureFillHatch";
import { buildOffsetExposureFill } from "./exposureFillOffset";
import type { ExposureCamParams } from "./exposurePitch";
import type { HatchSegment } from "./hatch";
import type { EngraveChain } from "./serpentine";
import {
  DEFAULT_TRACE_OFFSET_STRATEGY,
  type TraceOffsetStrategy,
} from "./traceOffsetStrategy";

export interface ExposureFillResult {
  segments: HatchSegment[];
  /** Toolpaths in plot/Gerber coordinates (Y-up). */
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
  concentricRegions: number;
  serpentineRegions: number;
  gapFillRegions: number;
  traceRegions: number;
  regionCount: number;
  ringCount: number;
  elementCounts: Record<"trace" | "pad" | "pour", number>;
}

export interface ExposureFillOptions {
  margin?: number;
  algorithm?: ExposureFillAlgorithm;
  traceOffsetStrategy?: TraceOffsetStrategy;
  /** Layer render from tracespace — required for hatch (WYSIWYG with viewer). */
  layerRender?: Element;
  layerType?: string | null;
}

export function buildExposureFill(
  plotTree: ImageTree,
  params: ExposureCamParams,
  options: ExposureFillOptions = {},
): ExposureFillResult {
  const margin = options.margin ?? 0;
  const algorithm = options.algorithm ?? DEFAULT_EXPOSURE_FILL_ALGORITHM;

  if (algorithm === "hatch") {
    if (!options.layerRender) {
      throw new Error("Для штриховки нужен render слоя (tracespace renderLayers)");
    }
    return buildHatchExposureFill(options.layerRender, plotTree, params, {
      margin,
      layerType: options.layerType,
    });
  }

  return buildOffsetExposureFill(
    plotTree,
    params,
    margin,
    options.traceOffsetStrategy ?? DEFAULT_TRACE_OFFSET_STRATEGY,
  );
}

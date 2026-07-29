import type { GerberTree } from "@tracespace/parser";
import type { ImageTree } from "@tracespace/plotter";
import type { Element } from "hast";

import { buildLayerModel, flattenLayerModel } from "../layer";
import {
  DEFAULT_EXPOSURE_FILL_ALGORITHM,
  type ExposureFillAlgorithm,
} from "./exposureAlgorithm";
import { buildHatchExposureFill } from "./exposureFillHatch";
import { buildVectorHatchExposureFill } from "./exposureFillVector";
import { buildOffsetExposureFillV2 } from "./exposureFillOffset";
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

export type ExposureFillSource = "vector" | "svg";

export interface ExposureFillOptions {
  margin?: number;
  algorithm?: ExposureFillAlgorithm;
  traceOffsetStrategy?: TraceOffsetStrategy;
  /** Layer render from tracespace — only for hatch + fillSource=svg. */
  layerRender?: Element;
  layerType?: string | null;
  /** Gerber parse tree — LPC/LPD pour flatten (vector hatch) and offset LayerModel. */
  parseTree?: GerberTree;
  /** vector = plot flatten (default); svg = legacy render WYSIWYG. */
  fillSource?: ExposureFillSource;
}

export function buildExposureFill(
  plotTree: ImageTree,
  params: ExposureCamParams,
  options: ExposureFillOptions = {},
): ExposureFillResult {
  const margin = options.margin ?? 0;
  const algorithm = options.algorithm ?? DEFAULT_EXPOSURE_FILL_ALGORITHM;
  const fillSource = options.fillSource ?? "vector";
  const strategy = options.traceOffsetStrategy ?? DEFAULT_TRACE_OFFSET_STRATEGY;

  if (algorithm === "hatch") {
    if (fillSource === "svg") {
      if (!options.layerRender) {
        throw new Error("Для SVG-штриховки нужен render слоя (fillSource=svg)");
      }
      return buildHatchExposureFill(options.layerRender, plotTree, params, {
        margin,
        layerType: options.layerType,
      });
    }

    return buildVectorHatchExposureFill(plotTree, options.parseTree, params, {
      margin,
      layerType: options.layerType,
    });
  }

  if (!options.parseTree) {
    throw new Error("Offset fill requires parseTree for LayerModel");
  }
  const model = buildLayerModel("", options.parseTree, plotTree, params.rowStep);
  const flattened = flattenLayerModel(model, params.rowStep);
  return buildOffsetExposureFillV2(model, flattened, params, margin, strategy, {
    layerType: options.layerType,
  });
}

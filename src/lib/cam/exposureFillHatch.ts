import type { ImageTree } from "../gerber/own/plotTypes";

import { planBoardHatch } from "./boardPlan";
import { countElementsByKind, extractExposureElements } from "./exposureElements";
import type { ExposureFillResult } from "./exposureFill";
import type { RenderFillRegion } from "./fillRegion";
import type { ExposureCamParams } from "./exposurePitch";

interface HatchExposureFillOptions {
  margin?: number;
  /** tracespace layer type — silkscreen stroke marks stay outline-only. */
  layerType?: string | null;
}

/**
 * Hatch fill regions through the board kernel only.
 * Returns an empty plan when wasm is not loaded (no JS scanline fallback).
 */
export function buildHatchFromFillRegions(
  regions: RenderFillRegion[],
  plotTree: ImageTree,
  params: ExposureCamParams,
  options: HatchExposureFillOptions = {},
): ExposureFillResult {
  const margin = options.margin ?? 0;
  const layerType = options.layerType;
  const elementCounts = countElementsByKind(extractExposureElements(plotTree, params.rowStep));

  const planned = planBoardHatch(regions, params, margin, layerType);
  if (!planned) {
    return {
      segments: [],
      chains: [],
      travelSegments: [],
      concentricRegions: 0,
      serpentineRegions: 0,
      traceRegions: 0,
      gapFillRegions: 0,
      regionCount: 0,
      ringCount: 0,
      elementCounts,
    };
  }

  return {
    segments: [],
    chains: planned.chains,
    travelSegments: planned.travelSegments,
    concentricRegions: 0,
    serpentineRegions: planned.serpentineRegions,
    traceRegions: planned.traceRegions,
    gapFillRegions: 0,
    regionCount: planned.regionCount,
    ringCount: planned.ringCount,
    elementCounts,
    mesh: planned.mesh,
  };
}

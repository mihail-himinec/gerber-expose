import type { ImageTree } from "../gerber/own/plotTypes";

import { differenceBoardPolygons, isolationRings, resolveFootprint } from "./boardPlan";
import { orderComponentGroupsNearestNeighbor } from "./chainOrdering";
import { countElementsByKind, extractExposureElements } from "./exposureElements";
import type { ExposureFillResult } from "./exposureFill";
import { buildHatchFromFillRegions } from "./exposureFillHatch";
import type { Point } from "./extractGeometry";
import type { ExposureCamParams } from "./exposurePitch";
import type { RenderFillRegion } from "./fillRegion";
import type { EngraveChain } from "./serpentine";
import type { FlattenedLayer } from "../layer";

/**
 * True copper area as polygons-with-holes. Each island is resolved with its own
 * fill rule (even-odd keeps letter counters / annular voids). Islands are NOT
 * re-unioned with NonZero — that would fill holes back in and break clear mode.
 * Runs through the board kernel only; without wasm, returns no copper.
 */
function copperFootprint(flattened: FlattenedLayer): Point[][] {
  return (
    resolveFootprint(
      flattened.islands.map((island) => ({
        contours: island.contours,
        evenOdd: island.evenOdd,
      })),
    ) ?? []
  );
}

/** Axis-aligned board rectangle from copper bounds, expanded by a border (source units). */
function boardRectFromBounds(
  bounds: FlattenedLayer["bounds"],
  border: number,
): Point[] {
  const minX = bounds.minX - border;
  const minY = bounds.minY - border;
  const maxX = bounds.maxX + border;
  const maxY = bounds.maxY + border;
  return [
    [minX, minY],
    [maxX, minY],
    [maxX, maxY],
    [minX, maxY],
  ];
}

function emptyCounts(): Record<"trace" | "pad" | "pour", number> {
  return { trace: 0, pad: 0, pour: 0 };
}

/**
 * Negative copper-clear: hatch the area between the board outline and the copper.
 * Board − copper runs through the board kernel only; without wasm, returns an empty plan.
 */
export function buildClearFill(
  flattened: FlattenedLayer,
  plotTree: ImageTree,
  params: ExposureCamParams,
  options: { margin?: number; border?: number; boardOutline?: Point[][] | null } = {},
): ExposureFillResult {
  const margin = options.margin ?? 0;
  const border = options.border ?? 0;
  const copper = copperFootprint(flattened);
  const board =
    options.boardOutline && options.boardOutline.length > 0
      ? options.boardOutline
      : [boardRectFromBounds(flattened.bounds, border)];

  const negative = differenceBoardPolygons(board, copper) ?? [];
  if (negative.length === 0) {
    return {
      segments: [],
      chains: [],
      travelSegments: [],
      concentricRegions: 0,
      serpentineRegions: 0,
      gapFillRegions: 0,
      traceRegions: 0,
      regionCount: 0,
      ringCount: 0,
      elementCounts: emptyCounts(),
    };
  }

  // One even-odd compound region — outers + copper holes hatched as the negative.
  const regions: RenderFillRegion[] = [
    { contours: negative, evenOdd: true, strokeFootprint: false },
  ];
  const result = buildHatchFromFillRegions(regions, plotTree, params, { margin });
  return {
    ...result,
    elementCounts: countElementsByKind(extractExposureElements(plotTree, params.rowStep)),
  };
}

/**
 * Isolation routing: concentric outward offsets of the copper outline. The first
 * pass sits one spot-radius outside the copper edge so the laser kerf starts at
 * the boundary; further passes widen the cleared channel.
 * Runs through the board kernel only; without wasm, returns an empty plan.
 */
export function buildIsolationFill(
  flattened: FlattenedLayer,
  plotTree: ImageTree,
  params: ExposureCamParams,
  passes: number,
): ExposureFillResult {
  const copper = copperFootprint(flattened);
  const passCount = Math.max(1, Math.round(passes));
  const groups: EngraveChain[][] = [];
  // Kernel only — without wasm isolation stays empty (no JS offsetPolygons).
  const kernelRings = isolationRings(copper, params.spotRadius, params.rowStep, passCount) ?? [];

  for (const ring of kernelRings) {
    if (ring.length < 3) {
      continue;
    }
    groups.push([{ points: ring as [number, number][], kind: "trace" }]);
  }

  if (groups.length === 0) {
    return {
      segments: [],
      chains: [],
      travelSegments: [],
      concentricRegions: 0,
      serpentineRegions: 0,
      gapFillRegions: 0,
      traceRegions: 0,
      regionCount: 0,
      ringCount: 0,
      elementCounts: emptyCounts(),
    };
  }

  const { chains, travelSegments } = orderComponentGroupsNearestNeighbor(groups);
  return {
    segments: [],
    chains,
    travelSegments,
    concentricRegions: 0,
    serpentineRegions: 0,
    gapFillRegions: 0,
    traceRegions: groups.length,
    regionCount: groups.length,
    ringCount: groups.length,
    elementCounts: countElementsByKind(extractExposureElements(plotTree, params.rowStep)),
  };
}

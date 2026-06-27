import type { ImageTree } from "@tracespace/plotter";

import type { BitmapMask } from "./bitmapFill";
import { orderChainsNearestNeighbor, orderComponentGroupsNearestNeighbor } from "./chainOrdering";
import { extractExposureGeometry } from "./copperRegions";
import type { Point } from "./extractGeometry";
import { resolveRegionStrategy } from "./fillStrategy";
import { fuseHatchSegments } from "./hatchFusion";
import type { RasterGridParams } from "./exposurePitch";
import type { HatchSegment } from "./hatch";
import { buildMaskComponentFill } from "./maskComponentFill";
import { paintConnectChains } from "./paintConnect";
import { generateConcentricFill } from "./concentric";
import { buildSerpentineChains, type EngraveChain } from "./serpentine";
import { generateVectorHatch } from "./vectorHatch";

export interface ExposureFillResult {
  segments: HatchSegment[];
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
  concentricRegions: number;
  serpentineRegions: number;
  gapFillRegions: number;
  regionCount: number;
}

export interface ExposureFillOptions {
  hatchAngleDeg?: number;
  hatchPasses?: number;
  margin?: number;
}

const MIN_MASK_COMPONENTS = 2;

function fillRegionSerpentine(
  region: Point[],
  params: RasterGridParams,
  hatchAngleDeg: number,
  hatchPasses: number,
): {
  segments: HatchSegment[];
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
} {
  const pitch = params.rowStep;
  const passCount = Math.max(1, Math.min(hatchPasses, 4));
  const angleStep = 180 / passCount;
  const passChains: EngraveChain[] = [];
  const passTravel: HatchSegment[] = [];
  const allSegments: HatchSegment[] = [];

  for (let pass = 0; pass < passCount; pass += 1) {
    const raw = generateVectorHatch(region, {
      pitch,
      angleDeg: hatchAngleDeg + angleStep * pass,
      endpointBleed: params.endpointBleed,
    });
    allSegments.push(...raw);
    const fused = fuseHatchSegments(raw, pitch, params.bridgeGap);
    const { chains, travelSegments } = buildSerpentineChains(
      fused,
      pitch,
      params.bridgeGap,
      region,
    );
    passChains.push(...chains);
    passTravel.push(...travelSegments);
  }

  const connected = paintConnectChains(passChains, region, {
    spotRadius: params.spotRadius,
  });

  return {
    segments: allSegments,
    chains: connected.chains,
    travelSegments: [...passTravel, ...connected.travelSegments],
  };
}

/** Plot-tree fallback when render mask is unavailable (headless bench). */
function buildPlotTreeExposureFill(
  plotTree: ImageTree,
  params: RasterGridParams,
  options: ExposureFillOptions,
): ExposureFillResult {
  const hatchAngleDeg = options.hatchAngleDeg ?? 0;
  const hatchPasses = Math.max(1, Math.min(options.hatchPasses ?? 1, 4));
  const margin = options.margin ?? 0;
  const { svgPolygons } = extractExposureGeometry(plotTree, params.rowStep);

  const islandChains: EngraveChain[] = [];
  const islandTravel: HatchSegment[] = [];
  const allSegments: HatchSegment[] = [];
  let concentricRegions = 0;
  let serpentineRegions = 0;

  for (const region of svgPolygons) {
    if (region.length < 3) {
      continue;
    }

    const strategy = resolveRegionStrategy(region, "auto", params.rowStep);

    if (strategy === "concentric") {
      const { ringGroups } = generateConcentricFill(region, {
        pitch: params.rowStep,
        margin,
        spotRadius: params.spotRadius,
      });
      const islandChainsLocal: EngraveChain[] = [];
      for (const ring of ringGroups) {
        const connected = paintConnectChains(ring, region, {
          spotRadius: params.spotRadius,
          maxWalk: params.rowStep * 4,
        });
        islandChainsLocal.push(...connected.chains);
        islandTravel.push(...connected.travelSegments);
      }
      if (islandChainsLocal.length > 0) {
        concentricRegions += 1;
        islandChains.push(...islandChainsLocal);
        continue;
      }
    }

    const { segments, chains, travelSegments } = fillRegionSerpentine(
      region,
      params,
      hatchAngleDeg,
      hatchPasses,
    );
    if (chains.length === 0) {
      continue;
    }

    serpentineRegions += 1;
    allSegments.push(...segments);
    islandChains.push(...chains);
    islandTravel.push(...travelSegments);
  }

  const { chains: orderedChains, travelSegments: orderTravel } =
    orderChainsNearestNeighbor(islandChains);

  return {
    segments: allSegments,
    chains: orderedChains,
    travelSegments: [...islandTravel, ...orderTravel],
    concentricRegions,
    serpentineRegions,
    gapFillRegions: 0,
    regionCount: svgPolygons.length,
  };
}

/**
 * WYSIWYG mask islands (primary) + plot-tree fallback for headless bench.
 */
export function buildExposureFill(
  plotTree: ImageTree,
  mask: BitmapMask,
  params: RasterGridParams,
  options: ExposureFillOptions = {},
): ExposureFillResult {
  if (mask.filledPixels < MIN_MASK_COMPONENTS) {
    return buildPlotTreeExposureFill(plotTree, params, options);
  }

  const fill = buildMaskComponentFill(mask, params, options);
  if (fill.chains.length === 0) {
    return buildPlotTreeExposureFill(plotTree, params, options);
  }

  const { chains: orderedChains, travelSegments: orderTravel } =
    orderComponentGroupsNearestNeighbor(fill.componentGroups);

  return {
    segments: fill.segments,
    chains: orderedChains,
    travelSegments: [...fill.travelSegments, ...orderTravel],
    concentricRegions: fill.concentricRegions,
    serpentineRegions: fill.serpentineRegions,
    gapFillRegions: 0,
    regionCount: fill.componentCount,
  };
}

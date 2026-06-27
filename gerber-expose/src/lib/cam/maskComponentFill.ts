import type { BitmapMask } from "./bitmapFill";
import {
  componentGrid,
  labelConnectedComponents,
} from "./bitmapComponents";
import { generateConcentricFill } from "./concentric";
import type { Point } from "./extractGeometry";
import type { RasterGridParams } from "./exposurePitch";
import type { HatchSegment } from "./hatch";
import { traceComponentBoundaryPolygon } from "./maskBoundary";
import { paintConnectMaskChains } from "./maskClip";
import type { EngraveChain } from "./serpentine";

export interface MaskComponentFillOptions {
  hatchAngleDeg?: number;
  hatchPasses?: number;
  margin?: number;
}

export interface MaskComponentFillResult {
  segments: HatchSegment[];
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
  componentGroups: EngraveChain[][];
  concentricRegions: number;
  serpentineRegions: number;
  componentCount: number;
}

function fillComponentConcentric(
  boundary: Point[],
  grid: Uint8Array,
  mask: BitmapMask,
  params: RasterGridParams,
  margin: number,
): {
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
} {
  const { ringGroups } = generateConcentricFill(boundary, {
    pitch: params.rowStep,
    margin,
    spotRadius: params.spotRadius,
  });

  const chains: EngraveChain[] = [];
  const travelSegments: HatchSegment[] = [];
  const maxWalk = params.rowStep * 4;

  for (const ring of ringGroups) {
    const connected = paintConnectMaskChains(ring, mask, grid, params.spotRadius, maxWalk);
    chains.push(...connected.chains);
    travelSegments.push(...connected.travelSegments);
  }

  return { chains, travelSegments };
}

/**
 * WYSIWYG fill: traced boundary → concentric inset contours (offset rings).
 * No scanline hatch — for 0.5 mm tracks this gives ~9 contour lines across width.
 */
export function buildMaskComponentFill(
  mask: BitmapMask,
  params: RasterGridParams,
  options: MaskComponentFillOptions = {},
): MaskComponentFillResult {
  const margin = options.margin ?? 0;
  const { labels, components } = labelConnectedComponents(mask);

  const componentGroups: EngraveChain[][] = [];
  const allTravel: HatchSegment[] = [];
  let concentricRegions = 0;
  let componentCount = 0;

  for (const stats of components) {
    if (stats.pixelCount < 2) {
      continue;
    }

    componentCount += 1;
    const grid = componentGrid(mask, labels, stats.id);
    const boundary = traceComponentBoundaryPolygon(grid, mask);
    if (boundary.length < 3) {
      continue;
    }

    const { chains, travelSegments } = fillComponentConcentric(
      boundary,
      grid,
      mask,
      params,
      margin,
    );
    if (chains.length === 0) {
      continue;
    }

    concentricRegions += 1;
    componentGroups.push(chains);
    allTravel.push(...travelSegments);
  }

  return {
    segments: [],
    chains: componentGroups.flat(),
    travelSegments: allTravel,
    componentGroups,
    concentricRegions,
    serpentineRegions: 0,
    componentCount,
  };
}

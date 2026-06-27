import type { BitmapMask } from "./bitmapFill";
import {
  componentGrid,
  labelConnectedComponents,
} from "./bitmapComponents";
import { generateConcentricFill } from "./concentric";
import type { Point } from "./extractGeometry";
import { polygonMinDimension } from "./extractGeometry";
import type { RasterGridParams } from "./exposurePitch";
import type { HatchSegment } from "./hatch";
import { traceComponentBoundaryPolygon } from "./maskBoundary";
import { clipChainsToMaskGridTolerant, paintConnectMaskChains } from "./maskClip";
import { generateConcentricRingsFromGrid } from "./maskConcentric";
import { decomposeRegionAtNecks } from "./regionDecompose";
import { simplifyRdp } from "./simplifyPolygon";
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
  ringCount: number;
}

function closeRing(points: Point[]): Point[] {
  if (points.length < 3) {
    return points;
  }
  const [fx, fy] = points[0];
  const [lx, ly] = points[points.length - 1];
  if (Math.hypot(fx - lx, fy - ly) > 1e-9) {
    return [...points, [fx, fy]];
  }
  return points;
}

function expectedRingCount(minDim: number, pitch: number, spotRadius: number): number {
  const usable = Math.max(0, minDim - spotRadius * 2);
  return Math.max(1, Math.floor(usable / (pitch * 2)) + 1);
}

function connectAndClipRings(
  ringGroups: EngraveChain[][],
  mask: BitmapMask,
  grid: Uint8Array,
  params: RasterGridParams,
): { chains: EngraveChain[]; travelSegments: HatchSegment[] } {
  const chains: EngraveChain[] = [];
  const travelSegments: HatchSegment[] = [];
  const maxWalk = params.rowStep * 4;

  for (const ring of ringGroups) {
    const connected = paintConnectMaskChains(ring, mask, grid, params.spotRadius, maxWalk);
    const clipped = clipChainsToMaskGridTolerant(
      connected.chains,
      mask,
      grid,
      params.spotRadius,
    );
    chains.push(...clipped);
    travelSegments.push(...connected.travelSegments);
  }

  return { chains, travelSegments };
}

function boundaryOutlineFallback(boundary: Point[]): EngraveChain[][] {
  if (boundary.length < 3) {
    return [];
  }
  return [[{ points: closeRing(boundary) }]];
}

function fillComponentConcentric(
  grid: Uint8Array,
  mask: BitmapMask,
  params: RasterGridParams,
  margin: number,
): {
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
  ringCount: number;
} {
  const boundary = traceComponentBoundaryPolygon(grid, mask);
  if (boundary.length < 3) {
    return { chains: [], travelSegments: [], ringCount: 0 };
  }

  const simplifyEpsilon = 0.55 / Math.max(mask.pixelsPerUnit, 1);
  const simplified = simplifyRdp(boundary, simplifyEpsilon, true);
  const minDim = polygonMinDimension(simplified);
  const expected = expectedRingCount(minDim, params.rowStep, params.spotRadius);

  const parts =
    minDim > params.rowStep * 4
      ? decomposeRegionAtNecks(simplified, params.rowStep)
      : [simplified];

  const clipperRingGroups: EngraveChain[][] = [];
  for (const part of parts) {
    if (part.length < 3) {
      continue;
    }
    const { ringGroups } = generateConcentricFill(part, {
      pitch: params.rowStep,
      margin,
      spotRadius: params.spotRadius,
    });
    clipperRingGroups.push(...ringGroups);
  }

  let ringGroups = clipperRingGroups;
  if (ringGroups.length < Math.max(1, expected * 0.55)) {
    const gridRings = generateConcentricRingsFromGrid(grid, mask, params, { skipKerf: true });
    if (gridRings.length > ringGroups.length) {
      ringGroups = gridRings;
    }
  }

  if (ringGroups.length === 0) {
    ringGroups = boundaryOutlineFallback(boundary);
  }

  const { chains, travelSegments } = connectAndClipRings(ringGroups, mask, grid, params);

  if (chains.length === 0 && boundary.length >= 3) {
    const fallback = boundaryOutlineFallback(boundary);
    const connected = connectAndClipRings(fallback, mask, grid, params);
    return {
      chains: connected.chains,
      travelSegments: connected.travelSegments,
      ringCount: fallback.length,
    };
  }

  return { chains, travelSegments, ringCount: ringGroups.length };
}

/**
 * WYSIWYG fill: every mask island gets at least an outline; small pads included.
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
  let ringCount = 0;

  for (const stats of components) {
    if (stats.pixelCount < 1) {
      continue;
    }

    componentCount += 1;
    const grid = componentGrid(mask, labels, stats.id);

    const { chains, travelSegments, ringCount: componentRings } = fillComponentConcentric(
      grid,
      mask,
      params,
      margin,
    );
    if (chains.length === 0) {
      continue;
    }

    concentricRegions += 1;
    ringCount += componentRings;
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
    ringCount,
  };
}

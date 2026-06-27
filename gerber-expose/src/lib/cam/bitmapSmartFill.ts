import { toolpathSegmentsFromMask } from "./bitmapFill";
import type { BitmapMask } from "./bitmapFill";
import {
  collectBoundaryPixels,
  componentGrid,
  convexHull,
  labelConnectedComponents,
  pixelsToSourcePolygon,
  type ComponentStats,
} from "./bitmapComponents";
import { generateConcentricFill } from "./concentric";
import type { RasterGridParams } from "./exposurePitch";
import type { HatchSegment } from "./hatch";
import type { EngraveChain } from "./serpentine";
import { buildSerpentineChains } from "./serpentine";

export interface SmartFillResult {
  segments: HatchSegment[];
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
  concentricRegions: number;
  rasterRegions: number;
}

type FillMode = "concentric" | "raster";

function componentFillMode(stats: ComponentStats, pitch: number, ppu: number): FillMode {
  const width = (stats.maxPx - stats.minPx + 1) / ppu;
  const height = (stats.maxPy - stats.minPy + 1) / ppu;
  const minDim = Math.min(width, height);
  const maxDim = Math.max(width, height);
  const aspect = maxDim / Math.max(minDim, 1e-9);

  if (stats.pixelCount < 4) {
    return "raster";
  }
  if (minDim < pitch * 1.8) {
    return "raster";
  }
  if (aspect > 3.2) {
    return "raster";
  }
  if (stats.pixelCount > 12_000) {
    return "raster";
  }
  return "concentric";
}

function fillComponentConcentric(
  mask: BitmapMask,
  labels: Uint32Array,
  stats: ComponentStats,
  params: RasterGridParams,
): { chains: EngraveChain[]; travelSegments: HatchSegment[] } {
  const boundary = collectBoundaryPixels(labels, mask.width, mask.height, stats.id);
  if (boundary.length < 3) {
    return { chains: [], travelSegments: [] };
  }

  const hull = convexHull(boundary);
  if (hull.length < 3) {
    return { chains: [], travelSegments: [] };
  }

  const polygon = pixelsToSourcePolygon(hull, mask);
  const { ringGroups } = generateConcentricFill(polygon, {
    pitch: params.rowStep,
    margin: 0,
    spotRadius: params.spotRadius,
  });

  const chains: EngraveChain[] = [];
  const travelSegments: HatchSegment[] = [];
  for (const ring of ringGroups) {
    if (ring.length > 0) {
      chains.push(...ring);
    }
  }

  return { chains, travelSegments };
}

function fillComponentRaster(
  mask: BitmapMask,
  labels: Uint32Array,
  stats: ComponentStats,
  params: RasterGridParams,
): HatchSegment[] {
  const grid = componentGrid(mask, labels, stats.id);
  return toolpathSegmentsFromMask(mask, grid, {
    ...params,
    bridgeGap: Math.min(params.bridgeGap, params.rowStep * 0.35),
  });
}

/** Bitmap WYSIWYG regions → concentric on pads, isolated raster on traces/pours. */
export function buildSmartBitmapFill(
  mask: BitmapMask,
  params: RasterGridParams,
): SmartFillResult {
  const { labels, components } = labelConnectedComponents(mask);
  const allSegments: HatchSegment[] = [];
  const allChains: EngraveChain[] = [];
  const allTravel: HatchSegment[] = [];
  let concentricRegions = 0;
  let rasterRegions = 0;

  for (const stats of components) {
    const mode = componentFillMode(stats, params.rowStep, mask.pixelsPerUnit);

    if (mode === "concentric") {
      const { chains, travelSegments } = fillComponentConcentric(mask, labels, stats, params);
      if (chains.length > 0) {
        concentricRegions += 1;
        allChains.push(...chains);
        allTravel.push(...travelSegments);
      } else {
        allSegments.push(...fillComponentRaster(mask, labels, stats, params));
        rasterRegions += 1;
      }
    } else {
      allSegments.push(...fillComponentRaster(mask, labels, stats, params));
      rasterRegions += 1;
    }
  }

  const { chains: rasterChains, travelSegments: rasterTravel } = buildSerpentineChains(
    allSegments,
    params.rowStep,
    Math.min(params.bridgeGap, params.rowStep * 0.35),
  );

  return {
    segments: allSegments,
    chains: [...allChains, ...rasterChains],
    travelSegments: [...allTravel, ...rasterTravel],
    concentricRegions,
    rasterRegions,
  };
}

import type { ImageTree } from "@tracespace/plotter";
import type { Element } from "hast";

import { orderComponentGroupsNearestNeighbor } from "./chainOrdering";
import { countElementsByKind, extractExposureElements } from "./exposureElements";
import type { ExposureFillResult } from "./exposureFill";
import { extractFillRegionsFromRender, type RenderFillRegion } from "./extractRenderGeometry";
import { boundingBox, polygonMinDimension, type Point } from "./extractGeometry";
import type { ExposureCamParams } from "./exposurePitch";
import { generateHatch, type HatchSegment } from "./hatch";
import { outlineChainsFromContours } from "./regionOutline";
import { serpentineOrder, type EngraveChain } from "./serpentine";

export interface HatchExposureFillOptions {
  margin?: number;
  /** tracespace layer type — silkscreen stroke marks stay outline-only. */
  layerType?: string | null;
}

/** One G1 chain per scanline — avoids serpentine bridges that fail clip on thin traces. */
function hatchSegmentsToChains(segments: HatchSegment[]): EngraveChain[] {
  return segments.map((segment) => ({
    points: [
      [segment.x1, segment.y1],
      [segment.x2, segment.y2],
    ],
  }));
}

/** Silk pad marks — outline only; copper/mask traces always get infill hatch. */
function shouldHatchStrokeFootprint(
  contours: Point[][],
  evenOdd: boolean,
  layerType: string | null | undefined,
): boolean {
  if (evenOdd) {
    return true;
  }

  if (layerType !== "silkscreen") {
    return true;
  }

  const contour = contours[0];
  if (!contour || contour.length < 3) {
    return false;
  }

  const bb = boundingBox([contour]);
  const width = bb.maxX - bb.minX;
  const height = bb.maxY - bb.minY;
  const minDim = polygonMinDimension(contour);
  const maxDim = Math.max(width, height, 1e-9);
  const aspect = maxDim / Math.max(minDim, 1e-9);

  return minDim < 0.012 || aspect > 10;
}

function hatchRegion(
  region: RenderFillRegion,
  params: ExposureCamParams,
  margin: number,
  layerType: string | null | undefined,
): {
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
} {
  const { contours, evenOdd, strokeFootprint = false } = region;
  const valid = contours.filter((contour) => contour.length >= 3);
  if (valid.length === 0) {
    return { chains: [], travelSegments: [] };
  }

  if (strokeFootprint && !shouldHatchStrokeFootprint(valid, evenOdd, layerType)) {
    return { chains: [], travelSegments: [] };
  }

  if (!evenOdd && valid.length === 1) {
    const contour = valid[0];
    const bbox = boundingBox([contour]);
    const segments = generateHatch([contour], bbox, {
      linePitch: params.rowStep,
      margin,
    });
    if (segments.length === 0) {
      return { chains: [], travelSegments: [] };
    }
    return {
      chains: hatchSegmentsToChains(serpentineOrder(segments, params.rowStep)),
      travelSegments: [],
    };
  }

  const bbox = boundingBox(valid);
  const segments = generateHatch(valid, bbox, {
    linePitch: params.rowStep,
    margin,
    evenOddCompound: evenOdd,
  });
  if (segments.length === 0) {
    return { chains: [], travelSegments: [] };
  }

  return {
    chains: hatchSegmentsToChains(serpentineOrder(segments, params.rowStep)),
    travelSegments: [],
  };
}

/** Hatch a list of fill regions — shared by SVG and vector flatten pipelines. */
export function buildHatchFromFillRegions(
  regions: RenderFillRegion[],
  plotTree: ImageTree,
  params: ExposureCamParams,
  options: HatchExposureFillOptions = {},
): ExposureFillResult {
  const margin = options.margin ?? 0;
  const layerType = options.layerType;

  const elementCounts = countElementsByKind(extractExposureElements(plotTree, params.rowStep));
  const componentGroups: EngraveChain[][] = [];
  const allTravel: HatchSegment[] = [];
  let serpentineRegions = 0;
  let traceRegions = 0;
  let ringCount = 0;

  for (const region of regions) {
    const { chains, travelSegments } = hatchRegion(region, params, margin, layerType);
    const outlineChains = outlineChainsFromContours(region.contours, params.rowStep);
    const regionChains = [...chains, ...outlineChains];
    if (regionChains.length === 0) {
      continue;
    }

    ringCount += outlineChains.length;

    const kind = region.evenOdd ? ("pour" as const) : ("trace" as const);
    if (region.evenOdd) {
      serpentineRegions += 1;
    } else {
      traceRegions += 1;
    }
    componentGroups.push(regionChains.map((chain) => ({ ...chain, kind })));
    allTravel.push(...travelSegments);
  }

  const { chains: orderedChains, travelSegments: orderTravel } =
    orderComponentGroupsNearestNeighbor(componentGroups);

  return {
    segments: [],
    chains: orderedChains,
    travelSegments: [...allTravel, ...orderTravel],
    concentricRegions: 0,
    serpentineRegions,
    traceRegions,
    gapFillRegions: 0,
    regionCount: regions.length,
    ringCount,
    elementCounts,
  };
}

/** Scanline hatch from tracespace layer render — WYSIWYG with board viewer. */
export function buildHatchExposureFill(
  render: Element,
  plotTree: ImageTree,
  params: ExposureCamParams,
  marginOrOptions: number | HatchExposureFillOptions = 0,
): ExposureFillResult {
  const options: HatchExposureFillOptions =
    typeof marginOrOptions === "number" ? { margin: marginOrOptions } : marginOrOptions;

  const regions = extractFillRegionsFromRender(render);
  return buildHatchFromFillRegions(regions, plotTree, params, options);
}

import type { ImageTree } from "@tracespace/plotter";
import type { Element } from "hast";

import { orderComponentGroupsNearestNeighbor } from "./chainOrdering";
import { offsetPolygons, polygonArea } from "./clipperGeom";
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

function signedArea(polygon: Point[]): number {
  let sum = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const [x1, y1] = polygon[i];
    const [x2, y2] = polygon[(i + 1) % polygon.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

function pointInPolygon(point: Point, polygon: Point[]): boolean {
  const [px, py] = point;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > py !== yj > py) {
      const xCross = xi + ((py - yi) / (yj - yi)) * (xj - xi);
      if (xCross > px) {
        inside = !inside;
      }
    }
  }
  return inside;
}

/** Outer rings CCW (positive area), holes CW — required for a correct Clipper inset. */
function orientForOffset(contours: Point[][], evenOdd: boolean): Point[][] {
  if (!evenOdd) {
    return contours.map((c) => (signedArea(c) < 0 ? [...c].reverse() : c));
  }
  return contours.map((c, i) => {
    let depth = 0;
    const probe = c[0];
    for (let j = 0; j < contours.length; j += 1) {
      if (j !== i && contours[j].length >= 3 && pointInPolygon(probe, contours[j])) {
        depth += 1;
      }
    }
    const wantOuter = depth % 2 === 0;
    const isCCW = signedArea(c) > 0;
    return isCCW === wantOuter ? c : [...c].reverse();
  });
}

/**
 * Kerf compensation: inset the region by the spot radius so the laser spot EDGE
 * tracks the Gerber boundary instead of the spot CENTER. Without this the burn
 * overshoots by one spot radius on every side (and, in negative mode, eats into
 * the copper we mean to keep). Features narrower than the spot vanish on inset —
 * we return null so the caller keeps the original outline (a single pass already
 * covers a sub-spot feature, overshoot there is unavoidable).
 */
function kerfCompensateContours(
  contours: Point[][],
  evenOdd: boolean,
  spotRadius: number,
  pitch: number,
): Point[][] | null {
  if (spotRadius <= 1e-6) {
    return contours;
  }
  const oriented = orientForOffset(contours, evenOdd);
  const inset = offsetPolygons(oriented, -spotRadius);
  const minArea = pitch * pitch * 0.02;
  const significant = inset.filter((c) => c.length >= 3 && polygonArea(c) >= minArea);
  return significant.length > 0 ? significant : null;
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
    const valid = region.contours.filter((contour) => contour.length >= 3);
    if (valid.length === 0) {
      continue;
    }

    // Silk marks are decorative — keep their exact outline; copper/mask get kerf
    // compensation so the spot edge (not its center) follows the boundary.
    const compensated =
      layerType === "silkscreen"
        ? valid
        : kerfCompensateContours(valid, region.evenOdd, params.spotRadius, params.rowStep) ??
          valid;

    const fillRegion: RenderFillRegion = { ...region, contours: compensated };
    const { chains, travelSegments } = hatchRegion(fillRegion, params, margin, layerType);
    const outlineChains = outlineChainsFromContours(compensated, params.rowStep);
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

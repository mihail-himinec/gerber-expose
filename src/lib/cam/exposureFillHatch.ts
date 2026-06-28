import type { ImageTree } from "@tracespace/plotter";
import type { Element } from "hast";

import { orderComponentGroupsNearestNeighbor } from "./chainOrdering";
import { countElementsByKind, extractExposureElements } from "./exposureElements";
import type { ExposureFillResult } from "./exposureFill";
import { extractFillRegionsFromRender } from "./extractRenderGeometry";
import { boundingBox, type Point } from "./extractGeometry";
import type { ExposureCamParams } from "./exposurePitch";
import { generateHatch, type HatchSegment } from "./hatch";
import { serpentineOrder, type EngraveChain } from "./serpentine";

export interface HatchExposureFillOptions {
  margin?: number;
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

function hatchRegion(
  contours: Point[][],
  evenOdd: boolean,
  params: ExposureCamParams,
  margin: number,
): {
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
} {
  const valid = contours.filter((contour) => contour.length >= 3);
  if (valid.length === 0) {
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
    evenOddCompound: evenOdd || valid.length > 1,
  });
  if (segments.length === 0) {
    return { chains: [], travelSegments: [] };
  }

  return {
    chains: hatchSegmentsToChains(serpentineOrder(segments, params.rowStep)),
    travelSegments: [],
  };
}

/** Scanline hatch from tracespace layer render — WYSIWYG with board viewer. */
export function buildHatchExposureFill(
  render: Element,
  plotTree: ImageTree,
  params: ExposureCamParams,
  marginOrOptions: number | HatchExposureFillOptions = 0,
): ExposureFillResult {
  const margin =
    typeof marginOrOptions === "number" ? marginOrOptions : (marginOrOptions.margin ?? 0);

  const regions = extractFillRegionsFromRender(render);
  const elementCounts = countElementsByKind(extractExposureElements(plotTree, params.rowStep));
  const componentGroups: EngraveChain[][] = [];
  const allTravel: HatchSegment[] = [];
  let serpentineRegions = 0;
  let traceRegions = 0;

  for (const region of regions) {
    const { chains, travelSegments } = hatchRegion(
      region.contours,
      region.evenOdd,
      params,
      margin,
    );
    if (chains.length === 0) {
      continue;
    }

    if (region.evenOdd) {
      serpentineRegions += 1;
      componentGroups.push(chains.map((chain) => ({ ...chain, kind: "pour" as const })));
    } else {
      traceRegions += 1;
      componentGroups.push(chains.map((chain) => ({ ...chain, kind: "trace" as const })));
    }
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
    ringCount: 0,
    elementCounts,
  };
}

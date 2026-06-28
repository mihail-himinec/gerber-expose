import type { ImageTree } from "@tracespace/plotter";

import { orderComponentGroupsNearestNeighbor } from "./chainOrdering";
import { countElementsByKind, extractExposureElements } from "./exposureElements";
import type { ExposureFillResult } from "./exposureFill";
import { boundingBox, extractLayerPolygonsFromPlot, type Point } from "./extractGeometry";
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

function fillPolygonHatch(
  polygon: Point[],
  params: ExposureCamParams,
  margin: number,
): EngraveChain[] {
  const bb = boundingBox([polygon]);
  const segments = generateHatch([polygon], bb, {
    linePitch: params.rowStep,
    margin,
  });
  if (segments.length === 0) {
    return [];
  }
  return hatchSegmentsToChains(serpentineOrder(segments, params.rowStep));
}

/** Scanline hatch — one buffered polygon per fill region. */
export function buildHatchExposureFill(
  plotTree: ImageTree,
  params: ExposureCamParams,
  marginOrOptions: number | HatchExposureFillOptions = 0,
): ExposureFillResult {
  const margin =
    typeof marginOrOptions === "number" ? marginOrOptions : (marginOrOptions.margin ?? 0);

  const elementCounts = countElementsByKind(extractExposureElements(plotTree, params.rowStep));
  const componentGroups: EngraveChain[][] = [];
  let serpentineRegions = 0;

  const polygons = extractLayerPolygonsFromPlot(plotTree);
  for (const polygon of polygons) {
    if (polygon.length < 3) {
      continue;
    }
    const chains = fillPolygonHatch(polygon, params, margin);
    if (chains.length === 0) {
      continue;
    }
    serpentineRegions += 1;
    componentGroups.push(chains.map((chain) => ({ ...chain, kind: "pour" as const })));
  }

  const { chains: orderedChains, travelSegments: orderTravel } =
    orderComponentGroupsNearestNeighbor(componentGroups);

  return {
    segments: [],
    chains: orderedChains,
    travelSegments: orderTravel,
    concentricRegions: 0,
    serpentineRegions,
    traceRegions: 0,
    gapFillRegions: 0,
    regionCount: serpentineRegions,
    ringCount: 0,
    elementCounts,
  };
}

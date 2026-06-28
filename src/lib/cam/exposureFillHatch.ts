import type { ImageTree } from "@tracespace/plotter";

import { orderComponentGroupsNearestNeighbor } from "./chainOrdering";
import {
  partitionGraphicHatchClusters,
  type HatchClusterMode,
} from "./compoundHatchCluster";
import { countElementsByKind, extractExposureElements } from "./exposureElements";
import type { ExposureFillResult } from "./exposureFill";
import { boundingBox, extractHatchGroupsFromPlot, type Point } from "./extractGeometry";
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

function fillContoursHatch(
  contours: Point[][],
  params: ExposureCamParams,
  margin: number,
  mode: HatchClusterMode,
): EngraveChain[] {
  const valid = contours.filter((contour) => contour.length >= 3);
  if (valid.length === 0) {
    return [];
  }

  const bb = boundingBox(valid);
  const segments = generateHatch(valid, bb, {
    linePitch: params.rowStep,
    margin,
    evenOddCompound: mode === "evenOdd",
    mergeIntervals: mode === "merge",
  });
  if (segments.length === 0) {
    return [];
  }
  return hatchSegmentsToChains(serpentineOrder(segments, params.rowStep));
}

/** Hatch one Gerber graphic — compound even-odd for frames/letter holes, per-contour for junctions. */
function fillGraphicHatch(
  group: Point[][],
  params: ExposureCamParams,
  margin: number,
): EngraveChain[][] {
  const clusters = partitionGraphicHatchClusters(group);
  const results: EngraveChain[][] = [];

  for (const cluster of clusters) {
    const chains = fillContoursHatch(cluster.contours, params, margin, cluster.mode);
    if (chains.length > 0) {
      results.push(chains);
    }
  }

  return results;
}

/** Scanline hatch grouped by Gerber graphic with even-odd holes (frames, O, e…). */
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

  const groups = extractHatchGroupsFromPlot(plotTree);
  for (const group of groups) {
    for (const chains of fillGraphicHatch(group, params, margin)) {
      serpentineRegions += 1;
      componentGroups.push(chains.map((chain) => ({ ...chain, kind: "pour" as const })));
    }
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

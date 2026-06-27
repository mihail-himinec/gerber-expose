import type { ImageTree } from "@tracespace/plotter";

import { orderComponentGroupsNearestNeighbor } from "./chainOrdering";
import { generateConcentricFill } from "./concentric";
import {
  countElementsByKind,
  extractExposureElements,
  padShapeToPolygon,
  type ExposureElement,
  type PadElement,
  type TraceElement,
} from "./exposureElements";
import { boundingBox, polygonMinDimension, type Point } from "./extractGeometry";
import { generateCircleConcentricFill, generateRectConcentricFill } from "./padFill";
import type { ExposureCamParams } from "./exposurePitch";
import { generateHatch, type HatchSegment } from "./hatch";
import { clipChainsToPolygon, hasConcaveVertices } from "./polygonTopology";
import { decomposeRegionAtNecks } from "./regionDecompose";
import { simplifyRdp } from "./simplifyPolygon";
import { buildSerpentineChains, type EngraveChain } from "./serpentine";
import { mergeConnectedTraces } from "./traceMerge";
import {
  buildTraceJunctionInfo,
  generateTraceFill,
  junctionToleranceFromPitch,
} from "./traceFill";
import type { TraceOffsetStrategy } from "./traceOffsetStrategy";

function prepareExposureElements(elements: ExposureElement[], junctionTolerance: number): ExposureElement[] {
  const traces: TraceElement[] = [];
  const rest: ExposureElement[] = [];

  for (const element of elements) {
    if (element.kind === "trace") {
      traces.push(element);
    } else {
      rest.push(element);
    }
  }

  return [...mergeConnectedTraces(traces, junctionTolerance), ...rest];
}

export interface ExposureFillResult {
  segments: HatchSegment[];
  /** Toolpaths in plot/Gerber coordinates (Y-up). */
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
  concentricRegions: number;
  serpentineRegions: number;
  gapFillRegions: number;
  traceRegions: number;
  regionCount: number;
  ringCount: number;
  elementCounts: Record<"trace" | "pad" | "pour", number>;
}

export interface ExposureFillOptions {
  margin?: number;
  traceOffsetStrategy?: TraceOffsetStrategy;
}

function expectedRingCount(minDim: number, pitch: number, spotRadius: number): number {
  const usable = Math.max(0, minDim - spotRadius * 2);
  return Math.max(1, Math.floor(usable / (pitch * 2)) + 1);
}

function prepareRegionPolygon(region: Point[], pitch: number): Point[] {
  if (hasConcaveVertices(region)) {
    return region;
  }
  const epsilon = Math.max(pitch * 0.08, 1e-6);
  const simplified = simplifyRdp(region, epsilon, true);
  return simplified.length >= 3 ? simplified : region;
}

function fillPadPolygonConcentric(
  region: Point[],
  params: ExposureCamParams,
  margin: number,
): {
  chains: EngraveChain[];
  ringCount: number;
} {
  const prepared = prepareRegionPolygon(region, params.rowStep);
  const minDim = polygonMinDimension(prepared);
  const expected = expectedRingCount(minDim, params.rowStep, params.spotRadius);

  let { ringGroups, ringCount } = generateConcentricFill(prepared, {
    pitch: params.rowStep,
    margin,
    spotRadius: params.spotRadius,
    clipParent: region,
  });

  if (ringCount < expected && prepared !== region) {
    const retry = generateConcentricFill(region, {
      pitch: params.rowStep,
      margin,
      spotRadius: params.spotRadius,
      clipParent: region,
    });
    if (retry.ringCount > ringCount) {
      ringGroups = retry.ringGroups;
      ringCount = retry.ringCount;
    }
  }

  const chains: EngraveChain[] = [];
  for (const ring of ringGroups) {
    for (const chain of ring) {
      if (chain.points.length >= 2) {
        chains.push({ points: [...chain.points] });
      }
    }
  }

  return { chains: clipChainsToPolygon(chains, region), ringCount };
}

function fillPad(
  pad: PadElement,
  params: ExposureCamParams,
  margin: number,
): {
  chains: EngraveChain[];
  ringCount: number;
} {
  const { shape } = pad;

  if (shape.type === "circle") {
    return generateCircleConcentricFill(shape.cx, shape.cy, shape.r, params, margin);
  }

  if (shape.type === "rect") {
    return generateRectConcentricFill(shape.x, shape.y, shape.xSize, shape.ySize, params, margin);
  }

  const polygon = padShapeToPolygon(shape);
  return fillPadPolygonConcentric(polygon, params, margin);
}

function fillPourHatch(
  region: Point[],
  params: ExposureCamParams,
  margin: number,
): {
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
} {
  const parts = decomposeRegionAtNecks(region, params.rowStep);
  const chains: EngraveChain[] = [];
  const travelSegments: HatchSegment[] = [];

  for (const part of parts) {
    if (part.length < 3) {
      continue;
    }

    const bbox = boundingBox([part]);
    const segments = generateHatch([part], bbox, {
      linePitch: params.rowStep,
      margin,
      union: false,
    });
    if (segments.length === 0) {
      continue;
    }

    const { chains: partChains, travelSegments: partTravel } = buildSerpentineChains(
      segments,
      params.rowStep,
      params.bridgeGap,
      part,
    );
    chains.push(...clipChainsToPolygon(partChains, part));
    travelSegments.push(...partTravel);
  }

  return { chains, travelSegments };
}

/**
 * Type-aware CAM from Gerber plot-tree (not SVG render):
 * - IMAGE_PATH → centerline + width
 * - CIRCLE/RECT flash → native dimensions
 * - REGION / complex polygon → hatch
 */
export function buildExposureFill(
  plotTree: ImageTree,
  params: ExposureCamParams,
  options: ExposureFillOptions = {},
): ExposureFillResult {
  const margin = options.margin ?? 0;
  const rawElements = extractExposureElements(plotTree, params.rowStep);
  const junctionTolerance = junctionToleranceFromPitch(params.rowStep);
  const elements = prepareExposureElements(rawElements, junctionTolerance);
  const elementCounts = countElementsByKind(elements);
  const traceJunctionInfo = buildTraceJunctionInfo(elements, junctionTolerance);
  const traceJunctionKeys = new Set(traceJunctionInfo.keys());

  const componentGroups: EngraveChain[][] = [];
  const allTravel: HatchSegment[] = [];
  let concentricRegions = 0;
  let serpentineRegions = 0;
  let traceRegions = 0;
  let ringCount = 0;

  for (const element of elements) {
    if (element.kind === "trace") {
      const chains = generateTraceFill(
        element.centerline,
        element.width,
        params,
        element.closed,
        {
          margin,
          junctionKeys: traceJunctionKeys,
          junctionTolerance,
          traceOffsetStrategy: options.traceOffsetStrategy,
        },
      );
      if (chains.length === 0) {
        continue;
      }
      traceRegions += 1;
      componentGroups.push(chains.map((chain) => ({ ...chain, kind: "trace" as const })));
      continue;
    }

    if (element.kind === "pad") {
      const { chains, ringCount: regionRings } = fillPad(element, params, margin);
      if (chains.length === 0) {
        continue;
      }
      concentricRegions += 1;
      ringCount += regionRings;
      componentGroups.push(chains.map((chain) => ({ ...chain, kind: "pad" as const })));
      continue;
    }

    const polygon = element.polygon;
    if (polygon.length < 3) {
      continue;
    }

    const { chains, travelSegments } = fillPourHatch(polygon, params, margin);
    if (chains.length === 0) {
      continue;
    }
    serpentineRegions += 1;
    componentGroups.push(chains.map((chain) => ({ ...chain, kind: "pour" as const })));
    allTravel.push(...travelSegments);
  }

  for (const junction of traceJunctionInfo.values()) {
    const hubRadius = junction.maxWidth / 2 + params.spotRadius * 0.25;
    const { chains, ringCount: junctionRings } = generateCircleConcentricFill(
      junction.point[0],
      junction.point[1],
      hubRadius,
      params,
      margin,
    );
    if (chains.length === 0) {
      continue;
    }
    concentricRegions += 1;
    ringCount += junctionRings;
    componentGroups.push(chains.map((chain) => ({ ...chain, kind: "trace" as const })));
  }

  const { chains: orderedChains, travelSegments: orderTravel } =
    orderComponentGroupsNearestNeighbor(componentGroups);

  return {
    segments: [],
    chains: orderedChains,
    travelSegments: [...allTravel, ...orderTravel],
    concentricRegions,
    serpentineRegions,
    traceRegions,
    gapFillRegions: 0,
    regionCount: elements.length,
    ringCount,
    elementCounts,
  };
}

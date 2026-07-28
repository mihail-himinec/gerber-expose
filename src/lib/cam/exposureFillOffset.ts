import type { ImageTree } from "@tracespace/plotter";

import type { FlattenedLayer, LayerModel } from "../layer";
import { orderComponentGroupsNearestNeighbor } from "./chainOrdering";
import { generateConcentricFill } from "./concentric";
import { connectedFootprintComponents } from "./copperComponents";
import {
  countElementsByKind,
  extractExposureElements,
  padShapeToPolygon,
  pourPrimaryContour,
  type ExposureElement,
  type PadElement,
  type TraceElement,
} from "./exposureElements";
import type { ExposureFillResult } from "./exposureFill";
import { boundingBox, polygonMinDimension, type Point } from "./extractGeometry";
import { generateIslandConcentric } from "./islandConcentric";
import { generateCircleConcentricFill, generateRectConcentricFill } from "./padFill";
import type { ExposureCamParams } from "./exposurePitch";
import { generateHatch, type HatchSegment } from "./hatch";
import { differencePolygons, offsetPolygons, unionPolygonsEvenOdd } from "./clipperGeom";
import { clipChainsToPolygon, hasConcaveVertices } from "./polygonTopology";
import { decomposeRegionAtNecks } from "./regionDecompose";
import { simplifyRdp } from "./simplifyPolygon";
import { buildSerpentineChains, type EngraveChain } from "./serpentine";
import { mergeConnectedTraces } from "./traceMerge";
import {
  buildTraceCorridorContours,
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

/** Legacy single-contour pour hatch (decomposes necks). */
function fillPourHatch(
  region: Point[],
  params: ExposureCamParams,
  margin: number,
  options: { clip?: boolean } = {},
): {
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
} {
  const clip = options.clip ?? true;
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
    // Scanline segments are inside the part by construction; clipping to the
    // exact boundary drops chains whose endpoints land on the outline.
    chains.push(...(clip ? clipChainsToPolygon(partChains, part) : partChains));
    travelSegments.push(...partTravel);
  }

  return { chains, travelSegments };
}

/**
 * V2 pour hatch — resolves contours the way the Gerber viewer composites one
 * graphic: a single even-odd union. Holes then survive at ANY contour winding
 * (letter counters stay open), self-touching "slit ring" regions become clean
 * bands, overlapping contours merge without double burn. No neck
 * decomposition: necks are copper and must be filled — splitting at them lost
 * the strips between parts. With `outline`, a kerf-inset contour pass runs
 * first and the hatch starts half a pitch inside it — otherwise the outermost
 * edge band (up to one pitch wide) stays unexposed.
 */
function fillPourHatchContours(
  contours: Point[][],
  evenOdd: boolean,
  params: ExposureCamParams,
  margin: number,
  options: { outline?: boolean } = {},
): {
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
} {
  const valid = contours.filter((c) => c.length >= 3);
  if (valid.length === 0) {
    return { chains: [], travelSegments: [] };
  }

  const resolved = unionPolygonsEvenOdd(valid);
  const polys = resolved.length > 0 ? resolved : valid;

  const outlineChains: EngraveChain[] = [];
  let hatchMargin = margin;
  if (options.outline) {
    const pushOutline = (ring: Point[]): void => {
      const points: [number, number][] = ring.map(([x, y]) => [x, y]);
      const [fx, fy] = points[0];
      const [lx, ly] = points[points.length - 1];
      if (Math.hypot(fx - lx, fy - ly) > 1e-6) {
        points.push([fx, fy]);
      }
      outlineChains.push({ points });
    };
    const kerf = offsetPolygons(polys, -params.spotRadius);
    if (kerf.length > 0) {
      for (const ring of kerf) {
        pushOutline(ring);
      }
      // Parts too thin for the kerf inset vanished from it — their own
      // boundary pass spans them with the spot, so outline them raw.
      const lost = differencePolygons(polys, offsetPolygons(kerf, params.spotRadius));
      for (const ring of lost) {
        pushOutline(ring);
      }
    } else {
      for (const ring of polys) {
        pushOutline(ring);
      }
    }
    hatchMargin = Math.max(margin, params.spotRadius);
  }

  const bbox = boundingBox(polys);
  const segments = generateHatch(polys, bbox, {
    linePitch: params.rowStep,
    margin: hatchMargin,
    evenOddCompound: evenOdd || polys.length > 1,
  });
  if (segments.length === 0) {
    return { chains: outlineChains, travelSegments: [] };
  }
  const { chains, travelSegments } = buildSerpentineChains(
    segments,
    params.rowStep,
    params.bridgeGap,
  );
  return { chains: [...outlineChains, ...chains], travelSegments };
}

function emptyResult(elementCounts: Record<"trace" | "pad" | "pour", number>): ExposureFillResult {
  return {
    segments: [],
    chains: [],
    travelSegments: [],
    concentricRegions: 0,
    serpentineRegions: 0,
    traceRegions: 0,
    gapFillRegions: 0,
    regionCount: 0,
    ringCount: 0,
    elementCounts,
  };
}

function finishOffsetFill(
  componentGroups: EngraveChain[][],
  allTravel: HatchSegment[],
  stats: {
    concentricRegions: number;
    serpentineRegions: number;
    traceRegions: number;
    ringCount: number;
    regionCount: number;
    elementCounts: Record<"trace" | "pad" | "pour", number>;
  },
): ExposureFillResult {
  const { chains: orderedChains, travelSegments: orderTravel } =
    orderComponentGroupsNearestNeighbor(componentGroups);

  return {
    segments: [],
    chains: orderedChains,
    travelSegments: [...allTravel, ...orderTravel],
    concentricRegions: stats.concentricRegions,
    serpentineRegions: stats.serpentineRegions,
    traceRegions: stats.traceRegions,
    gapFillRegions: 0,
    regionCount: stats.regionCount,
    ringCount: stats.ringCount,
    elementCounts: stats.elementCounts,
  };
}

/** Legacy type-aware CAM: plotTree elements, pourPrimaryContour drops holes. */
export function buildOffsetExposureFill(
  plotTree: ImageTree,
  params: ExposureCamParams,
  margin = 0,
  traceOffsetStrategy?: TraceOffsetStrategy,
): ExposureFillResult {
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
          traceOffsetStrategy,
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

    const polygon = pourPrimaryContour(element);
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

  return finishOffsetFill(componentGroups, allTravel, {
    concentricRegions,
    serpentineRegions,
    traceRegions,
    ringCount,
    regionCount: elements.length,
    elementCounts,
  });
}

/** Hatch the core left after concentric rings stop (wide island interior). */
function hatchResidual(
  contours: Point[][],
  params: ExposureCamParams,
  margin: number,
): {
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
} {
  const valid = contours.filter((c) => c.length >= 3);
  if (valid.length === 0) {
    return { chains: [], travelSegments: [] };
  }
  const bbox = boundingBox(valid);
  const segments = generateHatch(valid, bbox, {
    linePitch: params.rowStep,
    margin,
    evenOddCompound: valid.length > 1,
  });
  if (segments.length === 0) {
    return { chains: [], travelSegments: [] };
  }
  return buildSerpentineChains(segments, params.rowStep, params.bridgeGap);
}

/**
 * V2 offset fill: traces/pads from LayerModel.elements (centerlines preserved),
 * pours from FlattenedLayer (polarity-aware, all contours / even-odd holes kept).
 * Wide copper = one connected component → unified concentric inset, no seam hacks.
 * Silkscreen = decorative: solid hatch of stroke footprints, no kerf, no rings.
 */
export function buildOffsetExposureFillV2(
  model: LayerModel,
  flattened: FlattenedLayer,
  params: ExposureCamParams,
  margin = 0,
  traceOffsetStrategy?: TraceOffsetStrategy,
  options: { layerType?: string | null } = {},
): ExposureFillResult {
  const junctionTolerance = junctionToleranceFromPitch(params.rowStep);
  const elements = prepareExposureElements(model.elements, junctionTolerance);
  const elementCounts = countElementsByKind(elements);
  const tracesAndPads = elements.filter((el) => el.kind === "trace" || el.kind === "pad");
  const silkscreen = options.layerType === "silkscreen";

  const componentGroups: EngraveChain[][] = [];
  const allTravel: HatchSegment[] = [];
  let concentricRegions = 0;
  let serpentineRegions = 0;
  let traceRegions = 0;
  let ringCount = 0;
  let regionCount = 0;

  const thinWidth = params.spotRadius * 2 * 1.8;
  const footprints: { data: ExposureElement; contours: Point[][] }[] = [];

  for (const element of tracesAndPads) {
    if (silkscreen) {
      // Decorative marks: hatch the exact stroke footprint — kerf inset and
      // concentric rings are copper concerns and only make a mess of text.
      const contours =
        element.kind === "trace"
          ? buildTraceCorridorContours(element.centerline, element.width, element.closed)
          : [padShapeToPolygon(element.shape)].filter((p) => p.length >= 3);
      if (contours.length === 0) {
        continue;
      }
      const { chains, travelSegments } = fillPourHatchContours(
        contours,
        contours.length > 1,
        params,
        margin,
      );
      if (chains.length === 0) {
        continue;
      }
      regionCount += 1;
      if (element.kind === "trace") {
        traceRegions += 1;
      } else {
        serpentineRegions += 1;
      }
      componentGroups.push(
        chains.map((chain) => ({ ...chain, kind: element.kind as "trace" | "pad" })),
      );
      allTravel.push(...travelSegments);
      continue;
    }

    if (element.kind === "trace") {
      const corridors = buildTraceCorridorContours(
        element.centerline,
        element.width,
        element.closed,
      );
      if (corridors.length === 0) {
        const chains = generateTraceFill(
          element.centerline,
          Math.min(element.width, thinWidth),
          params,
          element.closed,
          { margin, traceOffsetStrategy },
        );
        if (chains.length > 0) {
          regionCount += 1;
          traceRegions += 1;
          componentGroups.push(chains.map((chain) => ({ ...chain, kind: "trace" as const })));
        }
        continue;
      }
      footprints.push({ data: element, contours: corridors });
      continue;
    }

    footprints.push({ data: element, contours: [padShapeToPolygon(element.shape)] });
  }

  const components = connectedFootprintComponents(footprints, {
    touchMargin: params.spotRadius * 0.5,
    heal: params.spotRadius,
  });

  for (const component of components) {
    // Isolated thin trace — a single centerline pass is the cleanest fill.
    // (Touching traces land in multi-item components and get rings, so the
    // union of their corridors — bus frames, junctions — is fully covered.)
    if (
      component.items.length === 1 &&
      component.items[0].kind === "trace" &&
      component.items[0].width <= thinWidth
    ) {
      const element = component.items[0];
      const chains = generateTraceFill(
        element.centerline,
        element.width,
        params,
        element.closed,
        { margin, traceOffsetStrategy },
      );
      if (chains.length > 0) {
        regionCount += 1;
        traceRegions += 1;
        componentGroups.push(chains.map((chain) => ({ ...chain, kind: "trace" as const })));
      }
      continue;
    }

    // Standalone pad — keep the exact circle/rect generators.
    if (component.items.length === 1 && component.items[0].kind === "pad") {
      const pad = component.items[0];
      const { chains, ringCount: regionRings } = fillPad(pad, params, margin);
      if (chains.length === 0) {
        continue;
      }
      regionCount += 1;
      concentricRegions += 1;
      ringCount += regionRings;
      componentGroups.push(chains.map((chain) => ({ ...chain, kind: "pad" as const })));
      continue;
    }

    const { ringGroups, ringCount: regionRings, residual } = generateIslandConcentric(
      component.contours,
      { pitch: params.rowStep, margin, spotRadius: params.spotRadius },
    );

    const chains: EngraveChain[] = [];
    for (const ring of ringGroups) {
      for (const chain of ring) {
        if (chain.points.length >= 2) {
          chains.push({ points: [...chain.points] });
        }
      }
    }

    // Wide core left after the last ring — hatch it, or the island center
    // stays unexposed. Thin slivers were already traced as outline passes.
    const wideResidual = residual.filter(
      (c) => polygonMinDimension(c) >= params.rowStep * 0.5,
    );
    if (wideResidual.length > 0) {
      const center = hatchResidual(wideResidual, params, 0);
      chains.push(...center.chains);
      allTravel.push(...center.travelSegments);
    }

    if (chains.length === 0) {
      continue;
    }
    regionCount += 1;
    concentricRegions += 1;
    ringCount += regionRings;
    const kind = component.items.every((item) => item.kind === "pad")
      ? ("pad" as const)
      : ("trace" as const);
    componentGroups.push(chains.map((chain) => ({ ...chain, kind })));
  }

  // Pours: polarity-composed islands when LPC present; otherwise all pour elements
  // with every contour (even-odd), never pourPrimaryContour alone.
  if (model.polarity.usesClear) {
    for (const island of flattened.islands) {
      if (island.source !== "pour") {
        continue;
      }
      const { chains, travelSegments } = fillPourHatchContours(
        island.contours,
        island.evenOdd,
        params,
        margin,
        { outline: !silkscreen },
      );
      if (chains.length === 0) {
        continue;
      }
      regionCount += 1;
      serpentineRegions += 1;
      componentGroups.push(chains.map((chain) => ({ ...chain, kind: "pour" as const })));
      allTravel.push(...travelSegments);
    }
  } else {
    for (const element of elements) {
      if (element.kind !== "pour") {
        continue;
      }
      const evenOdd = element.contours.length > 1;
      const { chains, travelSegments } = fillPourHatchContours(
        element.contours,
        evenOdd,
        params,
        margin,
        { outline: !silkscreen },
      );
      if (chains.length === 0) {
        continue;
      }
      regionCount += 1;
      serpentineRegions += 1;
      componentGroups.push(chains.map((chain) => ({ ...chain, kind: "pour" as const })));
      allTravel.push(...travelSegments);
    }
  }

  if (componentGroups.length === 0) {
    return emptyResult(elementCounts);
  }

  return finishOffsetFill(componentGroups, allTravel, {
    concentricRegions,
    serpentineRegions,
    traceRegions,
    ringCount,
    regionCount,
    elementCounts,
  });
}

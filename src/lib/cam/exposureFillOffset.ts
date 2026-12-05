import type { FlattenedLayer, LayerModel } from "../layer";
import {
  bufferCorridors,
  connectFootprints,
  fillOffsetFeatures,
  hatchSerpentineIslands,
  mergeTraceCenterlines,
  planOffsetRings,
  preparePourFills,
  type OffsetFeatureJob,
  type OffsetRingIsland,
  type PreparedPour,
  type SerpentineHatchIsland,
} from "./boardPlan";
import { orderComponentGroupsNearestNeighbor } from "./chainOrdering";
import {
  countElementsByKind,
  padShapeToPolygon,
  type ExposureElement,
  type TraceElement,
} from "./exposureElements";
import type { ExposureFillResult } from "./exposureFill";
import type { Point } from "./extractGeometry";
import type { ExposureCamParams } from "./exposurePitch";
import type { HatchSegment } from "./hatch";
import type { EngraveChain } from "./serpentine";
import {
  inflateTraceCorridors,
  junctionToleranceFromPitch,
  longestTraceCorridor,
  traceClipMargin,
} from "./traceFill";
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

  // Kernel only — without wasm keep centerlines unmerged (no JS join).
  const joined = mergeTraceCenterlines(traces, junctionTolerance);
  const merged = joined
    ? joined.map((trace) => ({ kind: "trace" as const, ...trace }))
    : traces;
  return [...merged, ...rest];
}

/**
 * Pour hatch — resolves contours the way the Gerber viewer composites one
 * graphic: a single even-odd union. Holes then survive at ANY contour winding
 * (letter counters stay open), self-touching "slit ring" regions become clean
 * bands, overlapping contours merge without double burn. No neck
 * decomposition: necks are copper and must be filled — splitting at them lost
 * the strips between parts. With `outline`, a kerf-inset contour pass runs
 * first and the hatch starts half a pitch inside it — otherwise the outermost
 * edge band (up to one pitch wide) stays unexposed.
 */
interface SerpentineHatch {
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
}

function hatchPolys(contours: Point[][], prepared?: PreparedPour): Point[][] {
  const valid = contours.filter((contour) => contour.length >= 3);
  if (prepared && prepared.resolved.length > 0) {
    return prepared.resolved;
  }
  return valid;
}

/**
 * Pour/residual hatch from the board kernel only.
 * Prefers the batched `hatchSerpentineIslands` result; never runs a JS scanline.
 */
function resolveSerpentineHatch(
  polys: Point[][],
  evenOddCompound: boolean,
  params: ExposureCamParams,
  hatchMargin: number,
  precomputed?: SerpentineHatch,
): SerpentineHatch {
  if (precomputed) {
    return precomputed;
  }
  if (polys.length === 0) {
    return { chains: [], travelSegments: [] };
  }
  const hatched = hatchSerpentineIslands(
    [polys],
    [evenOddCompound],
    [hatchMargin],
    params.rowStep,
    params.bridgeGap,
  );
  if (hatched?.[0]) {
    return toSerpentine(hatched[0]);
  }
  return { chains: [], travelSegments: [] };
}

function toSerpentine(island: SerpentineHatchIsland): SerpentineHatch {
  return {
    chains: island.chains.map((points) => ({ points: points as [number, number][] })),
    travelSegments: island.travel,
  };
}

function fillPourHatchContours(
  contours: Point[][],
  evenOdd: boolean,
  params: ExposureCamParams,
  margin: number,
  options: { outline?: boolean } = {},
  prepared?: PreparedPour,
  precomputed?: SerpentineHatch,
): {
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
} {
  const valid = contours.filter((c) => c.length >= 3);
  if (valid.length === 0) {
    return { chains: [], travelSegments: [] };
  }

  const outlineChains: EngraveChain[] = [];
  let hatchMargin = margin;
  let polys: Point[][];
  // Kernel preparePourFills only — without wasm, hatch raw contours and skip outline.
  if (prepared) {
    polys = prepared.resolved.length > 0 ? prepared.resolved : valid;
    for (const ring of prepared.outlines) {
      if (ring.length >= 2) {
        outlineChains.push({ points: ring as [number, number][] });
      }
    }
    if (options.outline) {
      hatchMargin = Math.max(margin, params.spotRadius);
    }
  } else {
    polys = valid;
  }

  const hatched = resolveSerpentineHatch(
    polys,
    evenOdd || polys.length > 1,
    params,
    hatchMargin,
    precomputed,
  );
  if (hatched.chains.length === 0) {
    return { chains: outlineChains, travelSegments: [] };
  }
  return { chains: [...outlineChains, ...hatched.chains], travelSegments: hatched.travelSegments };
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

/** Hatch the core left after concentric rings stop (wide island interior). */
function hatchResidual(
  contours: Point[][],
  params: ExposureCamParams,
  margin: number,
  precomputed?: SerpentineHatch,
): {
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
} {
  const valid = contours.filter((c) => c.length >= 3);
  if (valid.length === 0) {
    return { chains: [], travelSegments: [] };
  }
  return resolveSerpentineHatch(valid, valid.length > 1, params, margin, precomputed);
}

function ringsFromKernel(planned: OffsetRingIsland): {
  ringGroups: EngraveChain[][];
  ringCount: number;
  residual: Point[][];
} {
  const rings = planned.rings.filter((ring) => ring.length >= 2);
  return {
    ringGroups: [rings.map((points) => ({ points: points as [number, number][] }))],
    ringCount: rings.length,
    residual: planned.residual,
  };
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
  const corridorRequests: { points: Point[]; radius: number; closed: boolean }[] = [];
  const corridorIndex = new Map<TraceElement, number>();
  for (const element of tracesAndPads) {
    if (element.kind !== "trace") {
      continue;
    }
    corridorIndex.set(element, corridorRequests.length);
    corridorRequests.push({
      points: element.centerline,
      radius: Math.max(element.width / 2, 0.005),
      closed: element.closed,
    });
  }
  const corridorBatch = bufferCorridors(corridorRequests);
  // Kernel only — without wasm treat the corridor as missing (orphan centerline fill).
  const traceCorridors = (element: TraceElement): Point[][] => {
    const index = corridorIndex.get(element);
    if (corridorBatch && index !== undefined) {
      return corridorBatch[index] ?? [];
    }
    return [];
  };

  const silkJobs: Point[][][] = [];
  if (silkscreen) {
    for (const element of tracesAndPads) {
      const contours =
        element.kind === "trace"
          ? traceCorridors(element)
          : [padShapeToPolygon(element.shape)].filter((polygon) => polygon.length >= 3);
      if (contours.length > 0) {
        silkJobs.push(contours);
      }
    }
  }
  const silkPrepared = silkscreen
    ? preparePourFills(silkJobs, false, params.spotRadius)
    : null;

  const hatchJobs: { polys: Point[][]; evenOdd: boolean; margin: number }[] = [];
  const silkRecords: {
    element: (typeof tracesAndPads)[number];
    contours: Point[][];
    prepared?: PreparedPour;
    job: number;
  }[] = [];
  if (silkscreen) {
    let silkSlot = 0;
    for (const element of tracesAndPads) {
      const contours =
        element.kind === "trace"
          ? traceCorridors(element)
          : [padShapeToPolygon(element.shape)].filter((polygon) => polygon.length >= 3);
      if (contours.length === 0) {
        continue;
      }
      const prepared = silkPrepared?.[silkSlot];
      silkSlot += 1;
      const polys = hatchPolys(contours, prepared);
      let job = -1;
      if (polys.length > 0) {
        job = hatchJobs.length;
        hatchJobs.push({
          polys,
          evenOdd: contours.length > 1 || polys.length > 1,
          margin,
        });
      }
      silkRecords.push({ element, contours, prepared, job });
    }
  }

  const orphanTraces: TraceElement[] = [];
  for (const element of tracesAndPads) {
    if (silkscreen) {
      continue;
    }

    if (element.kind === "trace") {
      const corridors = traceCorridors(element);
      if (corridors.length === 0) {
        // No corridor polygon — still fill via the kernel centerline job.
        orphanTraces.push(element);
        continue;
      }
      footprints.push({ data: element, contours: corridors });
      continue;
    }

    footprints.push({ data: element, contours: [padShapeToPolygon(element.shape)] });
  }

  const touchMargin = params.spotRadius * 0.5;
  const heal = params.spotRadius;
  const joined = connectFootprints(
    footprints.map((item) => item.contours),
    touchMargin,
    heal,
  );
  // Kernel only — without wasm keep each footprint isolated (no JS union/heal).
  const components = joined
    ? joined.map((component) => ({
        items: component.itemIndices.map((index) => footprints[index].data),
        contours: component.contours,
      }))
    : footprints.map((item) => ({
        items: [item.data],
        contours: item.contours,
      }));

  const ringIslands: Point[][][] = [];
  const ringIndexByComponent: number[] = [];
  for (const component of components) {
    const isolatedThin =
      component.items.length === 1 &&
      component.items[0].kind === "trace" &&
      component.items[0].width <= thinWidth;
    const singlePad = component.items.length === 1 && component.items[0].kind === "pad";
    if (isolatedThin || singlePad) {
      ringIndexByComponent.push(-1);
      continue;
    }
    ringIndexByComponent.push(ringIslands.length);
    ringIslands.push(component.contours);
  }
  const plannedRings = planOffsetRings(ringIslands, {
    pitch: params.rowStep,
    margin,
    spotRadius: params.spotRadius,
  });

  const thinCorridors: Point[][] = [];
  const thinSlots: number[] = [];
  for (let componentIndex = 0; componentIndex < components.length; componentIndex += 1) {
    const component = components[componentIndex];
    const only = component.items[0];
    if (
      component.items.length !== 1 ||
      only.kind !== "trace" ||
      only.width > thinWidth
    ) {
      continue;
    }
    const corridor = longestTraceCorridor(traceCorridors(only));
    if (!corridor) {
      continue;
    }
    thinSlots.push(componentIndex);
    thinCorridors.push(corridor);
  }
  const inflatedCorridors = inflateTraceCorridors(thinCorridors, traceClipMargin(params));
  const thinClipByComponent = new Map<number, { corridor: Point[]; clip?: Point[] }>();
  for (let i = 0; i < thinSlots.length; i += 1) {
    const clip = inflatedCorridors?.[i];
    thinClipByComponent.set(thinSlots[i], {
      corridor: thinCorridors[i],
      clip: clip && clip.length >= 3 ? clip : undefined,
    });
  }

  const concentricByComponent = components.map((component, componentIndex) => {
    const only = component.items[0];
    const isolatedThin =
      component.items.length === 1 && only?.kind === "trace" && only.width <= thinWidth;
    const singlePad = component.items.length === 1 && only?.kind === "pad";
    if (isolatedThin || singlePad) {
      return null;
    }
    const planned = plannedRings?.[ringIndexByComponent[componentIndex]];
    return planned ? ringsFromKernel(planned) : null;
  });
  const residualJob = concentricByComponent.map((concentric) => {
    const valid = (concentric?.residual ?? []).filter((contour) => contour.length >= 3);
    if (valid.length === 0) {
      return -1;
    }
    const job = hatchJobs.length;
    hatchJobs.push({ polys: valid, evenOdd: valid.length > 1, margin: 0 });
    return job;
  });

  const pourJobs: { contours: Point[][]; evenOdd: boolean }[] = [];
  if (model.polarity.usesClear) {
    for (const island of flattened.islands) {
      if (island.source === "pour") {
        pourJobs.push({ contours: island.contours, evenOdd: island.evenOdd });
      }
    }
  } else {
    for (const element of elements) {
      if (element.kind === "pour") {
        pourJobs.push({
          contours: element.contours,
          evenOdd: element.contours.length > 1,
        });
      }
    }
  }
  const pourOutline = !silkscreen;
  const pourPrepared = preparePourFills(
    pourJobs.map((job) => job.contours),
    pourOutline,
    params.spotRadius,
  );
  const pourJob = pourJobs.map((job, index) => {
    const polys = hatchPolys(job.contours, pourPrepared?.[index]);
    if (polys.length === 0) {
      return -1;
    }
    const hatchMargin = pourOutline ? Math.max(margin, params.spotRadius) : margin;
    const slot = hatchJobs.length;
    hatchJobs.push({
      polys,
      evenOdd: job.evenOdd || polys.length > 1,
      margin: hatchMargin,
    });
    return slot;
  });

  const hatched = hatchSerpentineIslands(
    hatchJobs.map((job) => job.polys),
    hatchJobs.map((job) => job.evenOdd),
    hatchJobs.map((job) => job.margin),
    params.rowStep,
    params.bridgeGap,
  );
  const hatchAt = (index: number): SerpentineHatch | undefined => {
    if (!hatched || index < 0) {
      return undefined;
    }
    const island = hatched[index];
    return island ? toSerpentine(island) : undefined;
  };

  for (const record of silkRecords) {
    const { chains, travelSegments } = fillPourHatchContours(
      record.contours,
      record.contours.length > 1,
      params,
      margin,
      {},
      record.prepared,
      hatchAt(record.job),
    );
    if (chains.length === 0) {
      continue;
    }
    regionCount += 1;
    if (record.element.kind === "trace") {
      traceRegions += 1;
    } else {
      serpentineRegions += 1;
    }
    componentGroups.push(
      chains.map((chain) => ({ ...chain, kind: record.element.kind as "trace" | "pad" })),
    );
    allTravel.push(...travelSegments);
  }

  const featureJobs: OffsetFeatureJob[] = [];
  const featureSlot = new Map<number, number>();
  for (let componentIndex = 0; componentIndex < components.length; componentIndex += 1) {
    const only = components[componentIndex].items[0];
    if (
      components[componentIndex].items.length === 1 &&
      only?.kind === "trace" &&
      only.width <= thinWidth
    ) {
      const clip = thinClipByComponent.get(componentIndex)?.clip ?? [];
      featureSlot.set(componentIndex, featureJobs.length);
      featureJobs.push({
        kind: "trace",
        centerline: only.centerline,
        width: only.width,
        closed: only.closed,
        clip,
      });
      continue;
    }
    if (components[componentIndex].items.length === 1 && only?.kind === "pad") {
      featureSlot.set(componentIndex, featureJobs.length);
      const { shape } = only;
      if (shape.type === "circle") {
        featureJobs.push({ kind: "circle", cx: shape.cx, cy: shape.cy, r: shape.r });
      } else if (shape.type === "rect") {
        featureJobs.push({
          kind: "rect",
          x: shape.x,
          y: shape.y,
          xSize: shape.xSize,
          ySize: shape.ySize,
        });
      } else {
        featureJobs.push({ kind: "polygon", points: padShapeToPolygon(shape) });
      }
    }
  }
  const orphanFeatureSlots: number[] = [];
  for (const element of orphanTraces) {
    orphanFeatureSlots.push(featureJobs.length);
    featureJobs.push({
      kind: "trace",
      centerline: element.centerline,
      width: Math.min(element.width, thinWidth),
      closed: element.closed,
      clip: [],
    });
  }
  const featureFills = fillOffsetFeatures(
    featureJobs,
    params.rowStep,
    params.spotRadius,
    margin,
  );

  for (let orphanIndex = 0; orphanIndex < orphanTraces.length; orphanIndex += 1) {
    const plan = featureFills?.[orphanFeatureSlots[orphanIndex]];
    if (!plan || plan.chains.length === 0) {
      continue;
    }
    regionCount += 1;
    traceRegions += 1;
    componentGroups.push(
      plan.chains.map((points) => ({ points: points as [number, number][], kind: "trace" as const })),
    );
  }

  for (let componentIndex = 0; componentIndex < components.length; componentIndex += 1) {
    const component = components[componentIndex];
    const featurePlan = featureFills?.[featureSlot.get(componentIndex) ?? -1];
    // Isolated thin trace — kernel centerline fill only.
    if (
      component.items.length === 1 &&
      component.items[0].kind === "trace" &&
      component.items[0].width <= thinWidth
    ) {
      if (!featurePlan || featurePlan.chains.length === 0) {
        continue;
      }
      regionCount += 1;
      traceRegions += 1;
      componentGroups.push(
        featurePlan.chains.map((points) => ({
          points: points as [number, number][],
          kind: "trace" as const,
        })),
      );
      continue;
    }

    // Standalone pad — kernel circle/rect/polygon rings only (no JS fillPad).
    if (component.items.length === 1 && component.items[0].kind === "pad") {
      if (!featurePlan || featurePlan.chains.length === 0) {
        continue;
      }
      regionCount += 1;
      concentricRegions += 1;
      ringCount += featurePlan.ringCount;
      componentGroups.push(
        featurePlan.chains.map((points) => ({
          points: points as [number, number][],
          kind: "pad" as const,
        })),
      );
      continue;
    }

    const concentric = concentricByComponent[componentIndex];
    if (!concentric) {
      continue;
    }
    const { ringCount: regionRings, residual } = concentric;

    const chains: EngraveChain[] = [];
    for (const ring of concentric.ringGroups) {
      for (const chain of ring) {
        if (chain.points.length >= 2) {
          chains.push({ points: [...chain.points] });
        }
      }
    }

    // Wide core left after the last ring — hatch it, or the island center
    // stays unexposed. Thin slivers were already traced as outline passes;
    // the generator only returns pieces wider than the spot here.
    if (residual.length > 0) {
      const center = hatchResidual(residual, params, 0, hatchAt(residualJob[componentIndex]));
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

  for (let i = 0; i < pourJobs.length; i += 1) {
    const job = pourJobs[i];
    const { chains, travelSegments } = fillPourHatchContours(
      job.contours,
      job.evenOdd,
      params,
      margin,
      { outline: pourOutline },
      pourPrepared?.[i],
      hatchAt(pourJob[i]),
    );
    if (chains.length === 0) {
      continue;
    }
    regionCount += 1;
    serpentineRegions += 1;
    componentGroups.push(chains.map((chain) => ({ ...chain, kind: "pour" as const })));
    allTravel.push(...travelSegments);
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

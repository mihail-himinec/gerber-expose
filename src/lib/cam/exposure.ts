import type { PlotResult, ReadResult, RenderLayersResult } from "@tracespace/core";

import { buildLayerModel } from "../layer";
import type { Layer } from "../gerber/types";

import { buildCamPlan } from "./camPlan";
import {
  DEFAULT_EXPOSURE_FILL_ALGORITHM,
  type ExposureFillAlgorithm,
} from "./exposureAlgorithm";
import {
  extractExposureElements,
  type ExposureElement,
} from "./exposureElements";
import type { SourceUnits } from "../gerber/sourceUnits";
import { mmToSourceUnits, sourceUnitsToMm, viewBoxToMm } from "../gerber/sourceUnits";
import { buildExposureCamParams, pitchFromSpot } from "./exposurePitch";
import { buildExposureGcodeFromChains, type ExposureGcodeSettings, type GcodeJob } from "./gcode";
import type { HatchSegment } from "./hatch";
import { countEngraveLines } from "./serpentine";
import type { EngraveChain } from "./serpentine";
import {
  DEFAULT_TRACE_OFFSET_STRATEGY,
  type TraceOffsetStrategy,
} from "./traceOffsetStrategy";

export interface ExposurePlanSettings extends ExposureGcodeSettings {
  linePitch: number;
  autoPitch: boolean;
  spotDiameterMm: number;
  overlapRatio: number;
  margin: number;
  fillAlgorithm: ExposureFillAlgorithm;
  traceOffsetStrategy: TraceOffsetStrategy;
}

export interface TracePreviewStroke {
  centerline: Point[];
  width: number;
  closed: boolean;
}

export interface ExposurePlan {
  toolpathChains: EngraveChain[];
  displayChains: EngraveChain[];
  /** Gerber stroke footprints for preview (one subchain = one stroke). */
  displayTraceStrokes: TracePreviewStroke[];
  travelDisplaySegments: HatchSegment[];
  engraveLineCount: number;
  job: GcodeJob;
  debug: {
    sourceUnits: SourceUnits;
    pitchMm: number;
    pitchSource: number;
    maxLineMm: number;
    medianLineMm: number;
    concentricRegions: number;
    serpentineRegions: number;
    gapFillRegions: number;
    traceRegions: number;
    regionCount: number;
    ringCount: number;
  };
}

type Point = [number, number];

function chainsToMm(chains: EngraveChain[], units: SourceUnits): EngraveChain[] {
  if (units === "mm") {
    return chains;
  }

  return chains.map((chain) => ({
    points: chain.points.map(
      ([x, y]) => [sourceUnitsToMm(x, units), sourceUnitsToMm(y, units)] as Point,
    ),
  }));
}

function resolvePitchMm(settings: Partial<ExposurePlanSettings>): number {
  if (settings.autoPitch !== false) {
    const spot = settings.spotDiameterMm ?? 0.1;
    const overlap = settings.overlapRatio ?? 0.3;
    return pitchFromSpot(spot, overlap);
  }
  return settings.linePitch ?? 0.08;
}

function segmentLengthMm(segment: HatchSegment, units: SourceUnits): number {
  const dx = segment.x2 - segment.x1;
  const dy = segment.y2 - segment.y1;
  return sourceUnitsToMm(Math.hypot(dx, dy), units);
}

function chainSegments(chains: EngraveChain[]): HatchSegment[] {
  const segments: HatchSegment[] = [];
  for (const chain of chains) {
    for (let i = 1; i < chain.points.length; i += 1) {
      const [x1, y1] = chain.points[i - 1];
      const [x2, y2] = chain.points[i];
      segments.push({ x1, y1, x2, y2 });
    }
  }
  return segments;
}

function analyzeSegments(segments: HatchSegment[], units: SourceUnits, boardWidthMm: number) {
  const lengths = segments.map((segment) => segmentLengthMm(segment, units)).sort((a, b) => a - b);
  const maxLineMm = lengths[lengths.length - 1] ?? 0;
  const medianLineMm = lengths[Math.floor(lengths.length / 2)] ?? 0;
  return { maxLineMm, medianLineMm, boardWidthMm };
}

function flipYChains(chains: EngraveChain[]): EngraveChain[] {
  return chains.map((chain) => ({
    points: chain.points.map(([x, y]) => [x, -y] as Point),
  }));
}

function flipYSegments(segments: HatchSegment[]): HatchSegment[] {
  return segments.map((segment) => ({
    x1: segment.x1,
    y1: -segment.y1,
    x2: segment.x2,
    y2: -segment.y2,
  }));
}

function flipYPoints(points: Point[]): Point[] {
  return points.map(([x, y]) => [x, -y] as Point);
}

function traceStrokesForDisplay(elements: ExposureElement[]): TracePreviewStroke[] {
  return elements
    .filter((element): element is Extract<ExposureElement, { kind: "trace" }> => element.kind === "trace")
    .map((trace) => ({
      centerline: flipYPoints(trace.centerline),
      width: trace.width,
      closed: trace.closed,
    }));
}

/** Vector exposure: LayerModel → CamPlan → G-code. SVG render not used for geometry. */
export function planExposureFromLayer(
  plotResult: PlotResult,
  _renderLayersResult: RenderLayersResult,
  layerId: string,
  viewBox: [number, number, number, number],
  sourceUnits: SourceUnits,
  settings: Partial<ExposurePlanSettings>,
  _layers: Layer[] = [],
  readResult?: ReadResult,
): ExposurePlan {
  const tree = plotResult.plotTreesById[layerId];
  if (!tree) {
    throw new Error("Слой не найден в plotResult");
  }

  const parseTree = readResult?.parseTreesById[layerId];
  if (!parseTree) {
    throw new Error("parseTree не найден — нужен readResult для vector CAM");
  }

  const units = sourceUnits;
  const pitchMm = resolvePitchMm(settings);
  const spotMm = settings.spotDiameterMm ?? 0.1;
  const pitch = mmToSourceUnits(pitchMm, units);
  const spot = mmToSourceUnits(spotMm, units);

  const camParams = buildExposureCamParams(pitch, spot);
  const layer = _layers.find((item) => item.id === layerId);
  const model = buildLayerModel(layerId, parseTree, tree, pitch);
  const camPlan = buildCamPlan(model, camParams, {
    margin: settings.margin ?? 0,
    algorithm: settings.fillAlgorithm ?? DEFAULT_EXPOSURE_FILL_ALGORITHM,
    traceOffsetStrategy: settings.traceOffsetStrategy ?? DEFAULT_TRACE_OFFSET_STRATEGY,
    layerType: layer?.type ?? null,
  });
  const fill = camPlan.fill;

  if (fill.chains.length === 0) {
    throw new Error("Нет линий экспонирования — проверьте слой и параметры пятна/шага");
  }

  const elements = extractExposureElements(tree, pitch);
  const boardWidthMm = viewBoxToMm(viewBox, units)[2];
  const plotChains = fill.chains;
  const lineStats = analyzeSegments(chainSegments(plotChains), units, boardWidthMm);

  const displayChains = flipYChains(plotChains);
  const displayTraceStrokes = traceStrokesForDisplay(elements);
  const job = buildExposureGcodeFromChains(chainsToMm(plotChains, units), settings);

  return {
    toolpathChains: plotChains,
    displayChains,
    displayTraceStrokes,
    travelDisplaySegments: flipYSegments(fill.travelSegments),
    engraveLineCount: countEngraveLines(displayChains),
    job,
    debug: {
      sourceUnits: units,
      pitchMm,
      pitchSource: pitch,
      maxLineMm: lineStats.maxLineMm,
      medianLineMm: lineStats.medianLineMm,
      concentricRegions: fill.concentricRegions,
      serpentineRegions: fill.serpentineRegions,
      gapFillRegions: fill.gapFillRegions,
      traceRegions: fill.traceRegions,
      regionCount: fill.regionCount,
      ringCount: fill.ringCount,
    },
  };
}

export function effectiveLinePitchMm(settings: Partial<ExposurePlanSettings>): number {
  return resolvePitchMm(settings);
}

/** Settings that change exposure geometry (for live preview refresh). */
export function exposureGeometryFingerprint(
  layerId: string,
  settings: Partial<ExposurePlanSettings>,
): string {
  return JSON.stringify({
    layerId,
    linePitch: settings.linePitch,
    autoPitch: settings.autoPitch,
    spotDiameterMm: settings.spotDiameterMm,
    overlapRatio: settings.overlapRatio,
    margin: settings.margin,
    fillAlgorithm: settings.fillAlgorithm ?? DEFAULT_EXPOSURE_FILL_ALGORITHM,
    traceOffsetStrategy: settings.traceOffsetStrategy ?? DEFAULT_TRACE_OFFSET_STRATEGY,
  });
}

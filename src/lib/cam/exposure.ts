import type { PlotResult, ReadResult, RenderLayersResult } from "@tracespace/core";

import { buildLayerModel, flattenOutlineLayer } from "../layer";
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
import { DEFAULT_PROCESS_MODE, type ProcessMode } from "./processMode";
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
  /** Laser process — engrave copper, isolate around it, or clear the negative. */
  processMode: ProcessMode;
  /** Copper-clear border around the board (mm). */
  clearBorderMm: number;
  /** Isolation pass count. */
  isolationPasses: number;
  /** Drill pass (laser tool): beam dwell at each hole center (ms). */
  drillDwellMs: number;
  /** Drill pass (mill tool): safe travel height above stock (mm). */
  safeZMm: number;
  /** Drill pass (mill tool): final hole depth (mm, positive). */
  cutDepthMm: number;
  /** Drill pass (mill tool): peck increment per plunge (mm). */
  peckDepthMm: number;
  /** Drill pass (mill tool): plunge feed while cutting (mm/min). */
  plungeFeedMm: number;
  /** Drill pass (mill tool): drill/end-mill diameter (mm). */
  toolDiameterMm: number;
  /** Drill pass (mill tool): spindle speed (RPM). */
  spindleRpm: number;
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
  /** Mill drill fit check — present only for the mill tool. */
  drillFit?: DrillFitInfo;
}

/** Bit-vs-hole size summary for the mill drill pass (mm). */
export interface DrillFitInfo {
  toolDiameterMm: number;
  minHoleMm: number;
  maxHoleMm: number;
  holeCount: number;
  /** Holes smaller than the bit — they get drilled oversized to the bit diameter. */
  oversizedCount: number;
  /** Holes wider than the bit — opened to size by circle-milling. */
  milledCount: number;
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

function signedArea(polygon: Point[]): number {
  let sum = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const [x1, y1] = polygon[i];
    const [x2, y2] = polygon[(i + 1) % polygon.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

/** Closed board-outline loops (plot coords, CCW) from the outline layer, if present. */
function boardOutlinePolygons(plotResult: PlotResult, layers: Layer[]): Point[][] | null {
  const outline = layers.find((layer) => layer.type === "outline");
  if (!outline) {
    return null;
  }
  const tree = plotResult.plotTreesById[outline.id];
  if (!tree) {
    return null;
  }

  const flat = flattenOutlineLayer(tree);
  const candidates: { polygon: Point[]; area: number }[] = [];
  for (const island of flat.islands) {
    for (const contour of island.contours) {
      if (contour.length < 3) {
        continue;
      }
      const area = Math.abs(signedArea(contour));
      if (area < 1e-9) {
        continue;
      }
      candidates.push({
        polygon: signedArea(contour) < 0 ? [...contour].reverse() : contour,
        area,
      });
    }
  }
  if (candidates.length === 0) {
    return null;
  }

  // Drop tiny loops (mounting-hole circles, fiducials drawn on the outline layer)
  // so only real board outlines define the clear boundary.
  const maxArea = candidates.reduce((max, item) => Math.max(max, item.area), 0);
  const loops = candidates
    .filter((item) => item.area >= maxArea * 0.05)
    .map((item) => item.polygon);
  return loops.length > 0 ? loops : null;
}

/** Bounding box (mm) of outline loops (source-unit plot coords), or null. */
function polygonsBoundsMm(
  loops: Point[][],
  units: SourceUnits,
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const loop of loops) {
    for (const [x, y] of loop) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (!Number.isFinite(minX)) {
    return null;
  }
  return {
    minX: sourceUnitsToMm(minX, units),
    minY: sourceUnitsToMm(minY, units),
    maxX: sourceUnitsToMm(maxX, units),
    maxY: sourceUnitsToMm(maxY, units),
  };
}

/** Job origin reference bbox (mm) from the board outline layer, when present. */
export function jobOriginBoundsMm(
  plotResult: PlotResult,
  layers: Layer[],
  units: SourceUnits,
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const outline = boardOutlinePolygons(plotResult, layers);
  if (!outline) {
    return null;
  }
  return polygonsBoundsMm(outline, units);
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

/** Reflect an X coordinate about the viewBox center (matches viewer mirrorBottomX). */
function mirrorXValue(x: number, viewBox: [number, number, number, number]): number {
  return viewBox[0] * 2 + viewBox[2] - x;
}

function mirrorChainsX(
  chains: EngraveChain[],
  viewBox: [number, number, number, number],
): EngraveChain[] {
  return chains.map((chain) => ({
    points: chain.points.map(([x, y]) => [mirrorXValue(x, viewBox), y] as Point),
  }));
}

function mirrorSegmentsX(
  segments: HatchSegment[],
  viewBox: [number, number, number, number],
): HatchSegment[] {
  return segments.map((segment) => ({
    x1: mirrorXValue(segment.x1, viewBox),
    y1: segment.y1,
    x2: mirrorXValue(segment.x2, viewBox),
    y2: segment.y2,
  }));
}

function mirrorLoopsX(
  loops: Point[][],
  viewBox: [number, number, number, number],
): Point[][] {
  return loops.map((loop) => loop.map(([x, y]) => [mirrorXValue(x, viewBox), y] as Point));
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
  /**
   * Bottom-side jobs flip the board physically, so the toolpath and origin are
   * mirrored in X about the board center — same reflection the viewer applies
   * for display. Keeps the preview and the engraved result identical.
   */
  mirrorX = false,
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
  const processMode = settings.processMode ?? DEFAULT_PROCESS_MODE;
  const nativeOutline = boardOutlinePolygons(plotResult, _layers);
  // Fill is generated in native space; the resulting chains are mirrored as a
  // whole below, so the clear region stays consistent.
  const boardOutline = processMode === "clear" ? nativeOutline : null;
  const camPlan = buildCamPlan(model, camParams, {
    margin: settings.margin ?? 0,
    algorithm: settings.fillAlgorithm ?? DEFAULT_EXPOSURE_FILL_ALGORITHM,
    traceOffsetStrategy: settings.traceOffsetStrategy ?? DEFAULT_TRACE_OFFSET_STRATEGY,
    layerType: layer?.type ?? null,
    processMode,
    clearBorder: mmToSourceUnits(settings.clearBorderMm ?? 1, units),
    isolationPasses: settings.isolationPasses ?? 4,
    boardOutline,
  });
  const fill = camPlan.fill;

  if (fill.chains.length === 0) {
    throw new Error("Нет линий экспонирования — проверьте слой и параметры пятна/шага");
  }

  const elements = extractExposureElements(tree, pitch);
  const boardWidthMm = viewBoxToMm(viewBox, units)[2];
  const plotChains = mirrorX ? mirrorChainsX(fill.chains, viewBox) : fill.chains;
  const travelSegments = mirrorX
    ? mirrorSegmentsX(fill.travelSegments, viewBox)
    : fill.travelSegments;
  const lineStats = analyzeSegments(chainSegments(plotChains), units, boardWidthMm);

  const displayChains = flipYChains(plotChains);
  const displayTraceStrokes = traceStrokesForDisplay(elements);
  const originOutline =
    nativeOutline && mirrorX ? mirrorLoopsX(nativeOutline, viewBox) : nativeOutline;
  const originBounds = originOutline ? polygonsBoundsMm(originOutline, units) : null;
  const job = buildExposureGcodeFromChains(chainsToMm(plotChains, units), {
    ...settings,
    originBounds,
  });

  return {
    toolpathChains: plotChains,
    displayChains,
    displayTraceStrokes,
    travelDisplaySegments: flipYSegments(travelSegments),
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
    processMode: settings.processMode ?? DEFAULT_PROCESS_MODE,
    clearBorderMm: settings.clearBorderMm,
    isolationPasses: settings.isolationPasses,
    drillDwellMs: settings.drillDwellMs,
    safeZMm: settings.safeZMm,
    cutDepthMm: settings.cutDepthMm,
    peckDepthMm: settings.peckDepthMm,
    plungeFeedMm: settings.plungeFeedMm,
    toolDiameterMm: settings.toolDiameterMm,
    spindleRpm: settings.spindleRpm,
  });
}

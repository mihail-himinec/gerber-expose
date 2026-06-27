import type { PlotResult, RenderLayersResult } from "@tracespace/core";
import type { Element } from "hast";

import { rasterizeLayerToMask } from "./bitmapFill";
import { buildExposureFill } from "./exposureFill";
import type { SourceUnits } from "../gerber/sourceUnits";
import { mmToSourceUnits, sourceUnitsToMm, viewBoxToMm } from "../gerber/sourceUnits";
import { buildRasterGridParams, pitchFromSpot } from "./exposurePitch";
import { buildExposureGcodeFromChains, type ExposureGcodeSettings, type GcodeJob } from "./gcode";
import type { HatchSegment } from "./hatch";
import { countEngraveLines } from "./serpentine";
import type { EngraveChain } from "./serpentine";

export interface ExposurePlanSettings extends ExposureGcodeSettings {
  linePitch: number;
  autoPitch: boolean;
  spotDiameterMm: number;
  overlapRatio: number;
  rasterDpi: number;
  margin: number;
  hatchAngleDeg: number;
  hatchPasses: number;
}

export interface ExposurePlan {
  toolpathChains: EngraveChain[];
  displayChains: EngraveChain[];
  travelDisplaySegments: HatchSegment[];
  engraveLineCount: number;
  job: GcodeJob;
  debug: {
    sourceUnits: SourceUnits;
    pitchMm: number;
    pitchSource: number;
    pixelsPerUnit: number;
    maskWidth: number;
    maskHeight: number;
    filledPixels: number;
    copperFillPct: number;
    maxLineMm: number;
    medianLineMm: number;
    concentricRegions: number;
    rasterRegions: number;
    gapFillRegions: number;
    serpentineRegions: number;
    regionCount: number;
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

/** WYSIWYG exposure: render layer → bitmap → scanlines → G-code. */
export async function planExposureFromLayer(
  plotResult: PlotResult,
  renderLayersResult: RenderLayersResult,
  layerId: string,
  viewBox: [number, number, number, number],
  sourceUnits: SourceUnits,
  settings: Partial<ExposurePlanSettings>,
): Promise<ExposurePlan> {
  const tree = plotResult.plotTreesById[layerId];
  const render = renderLayersResult.rendersById[layerId] as Element | undefined;
  if (!tree) {
    throw new Error("Слой не найден в plotResult");
  }
  if (!render) {
    throw new Error("Слой не найден в renderLayersResult");
  }

  const units = sourceUnits;
  const pitchMm = resolvePitchMm(settings);
  const spotMm = settings.spotDiameterMm ?? 0.1;
  const rasterDpi = settings.rasterDpi ?? 800;
  const pitch = mmToSourceUnits(pitchMm, units);
  const spot = mmToSourceUnits(spotMm, units);

  const rasterParams = buildRasterGridParams(viewBox, units, pitch, spot, rasterDpi);
  const mask = await rasterizeLayerToMask(render, viewBox, rasterParams.pixelsPerUnit);
  const fill = buildExposureFill(tree, mask, rasterParams, {
    hatchAngleDeg: settings.hatchAngleDeg ?? 0,
    hatchPasses: settings.hatchPasses ?? 1,
    margin: settings.margin ?? 0,
  });
  if (fill.chains.length === 0) {
    throw new Error("Нет линий экспонирования — уменьшите шаг или увеличьте Raster DPI");
  }

  const boardWidthMm = viewBoxToMm(viewBox, units)[2];
  const lineStats = analyzeSegments(
    fill.segments.length > 0 ? fill.segments : chainSegments(fill.chains),
    units,
    boardWidthMm,
  );
  const copperFillPct = (mask.filledPixels / (mask.width * mask.height)) * 100;

  const displayChains = fill.chains;
  const plotChains = flipYChains(fill.chains);
  const job = buildExposureGcodeFromChains(chainsToMm(plotChains, units), settings);

  return {
    toolpathChains: plotChains,
    displayChains,
    travelDisplaySegments: fill.travelSegments,
    engraveLineCount: countEngraveLines(displayChains),
    job,
    debug: {
      sourceUnits: units,
      pitchMm,
      pitchSource: pitch,
      pixelsPerUnit: mask.pixelsPerUnit,
      maskWidth: mask.width,
      maskHeight: mask.height,
      filledPixels: mask.filledPixels,
      copperFillPct,
      maxLineMm: lineStats.maxLineMm,
      medianLineMm: lineStats.medianLineMm,
      concentricRegions: fill.concentricRegions,
      rasterRegions: fill.serpentineRegions,
      gapFillRegions: fill.gapFillRegions,
      serpentineRegions: fill.serpentineRegions,
      regionCount: fill.regionCount,
    },
  };
}

export function effectiveLinePitchMm(settings: Partial<ExposurePlanSettings>): number {
  return resolvePitchMm(settings);
}

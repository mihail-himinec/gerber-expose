import type { PlotResult } from "../gerber/types";

import type { Layer } from "../gerber/types";
import type { SourceUnits } from "../gerber/sourceUnits";
import { mmToSourceUnits, sourceUnitsToMm } from "../gerber/sourceUnits";

import { offsetCenterlines } from "./boardPlan";
import type { ExposurePlan } from "./exposure";
import { jobOriginBoundsMm } from "./exposure";
import type { ExposureGcodeSettings } from "./gcode";
import { extractOutlineLoops } from "./outlineExtract";
import { buildMillOutlineGcodeFromChains } from "./millOutlineGcode";
import type { EngraveChain } from "./serpentine";

interface OutlinePlanSettings extends ExposureGcodeSettings {
  safeZMm?: number;
  cutDepthMm?: number;
  peckDepthMm?: number;
  plungeFeedMm?: number;
  toolDiameterMm?: number;
  spindleRpm?: number;
  /** Extra outward offset beyond stroke/2 + tool radius (mm). */
  margin?: number;
}

type Point = [number, number];

function flipYChains(chains: EngraveChain[]): EngraveChain[] {
  return chains.map((chain) => ({
    points: chain.points.map(([x, y]) => [x, -y] as Point),
    kind: chain.kind,
  }));
}

function chainsToMm(chains: EngraveChain[], units: SourceUnits): EngraveChain[] {
  return chains.map((chain) => ({
    ...chain,
    points: chain.points.map(
      ([x, y]) => [sourceUnitsToMm(x, units), sourceUnitsToMm(y, units)] as Point,
    ),
  }));
}

export function planOutlineFromLayer(
  plotResult: PlotResult,
  layerId: string,
  layers: Layer[],
  sourceUnits: SourceUnits,
  settings: Partial<OutlinePlanSettings>,
  /** When false, skip G-code emission (restore/overlay rebuild only). */
  includeGcode = true,
): ExposurePlan {
  const loops = extractOutlineLoops(plotResult, layerId);
  if (loops.length === 0) {
    throw new Error("Нет контура в outline-слое");
  }

  const toolDiameterMm = settings.toolDiameterMm ?? 0.8;
  const toolRadiusSource = mmToSourceUnits(toolDiameterMm, sourceUnits) / 2;
  const marginSource = mmToSourceUnits(settings.margin ?? 0, sourceUnits);

  const jobs: { centerline: Point[]; delta: number }[] = [];
  for (const loop of loops) {
    const joinTol = Math.max(loop.strokeWidth * 0.75, 0.05);
    const [fx, fy] = loop.centerline[0];
    const [lx, ly] = loop.centerline[loop.centerline.length - 1];
    if (Math.hypot(fx - lx, fy - ly) > joinTol) {
      continue;
    }
    jobs.push({
      centerline: loop.centerline,
      delta: loop.strokeWidth / 2 + toolRadiusSource + marginSource,
    });
  }

  // Kernel only — without wasm outline stays empty (no JS offsetCenterlinePass).
  const kernelPaths =
    offsetCenterlines(
      jobs.map((job) => job.centerline),
      jobs.map((job) => job.delta),
      true,
    ) ?? [];
  const plotChains: EngraveChain[] = [];
  for (const offsetPath of kernelPaths) {
    if (offsetPath.length < 2) {
      continue;
    }
    plotChains.push({ points: offsetPath, kind: "path" });
  }

  if (plotChains.length === 0) {
    throw new Error("Не удалось построить траекторию контура");
  }

  const displayChains = flipYChains(plotChains);
  const job = includeGcode
    ? buildMillOutlineGcodeFromChains(chainsToMm(plotChains, sourceUnits), {
        safeZMm: settings.safeZMm,
        cutDepthMm: settings.cutDepthMm,
        peckDepthMm: settings.peckDepthMm,
        plungeFeedMm: settings.plungeFeedMm,
        toolDiameterMm: settings.toolDiameterMm,
        spindleRpm: settings.spindleRpm,
        feedRate: settings.feedRate,
        origin: settings.origin,
        header: settings.header,
        originBounds: jobOriginBoundsMm(plotResult, layers, sourceUnits),
      })
    : {
        gcode: "",
        lineCount: 0,
        segmentCount: 0,
        chainCount: plotChains.length,
        bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
      };

  let segmentCount = 0;
  for (const chain of plotChains) {
    segmentCount += Math.max(0, chain.points.length - 1);
  }

  return {
    toolpathChains: plotChains,
    displayChains,
    displayTraceStrokes: [],
    travelDisplaySegments: [],
    engraveLineCount: segmentCount,
    job,
    debug: {
      sourceUnits,
      pitchMm: 0,
      pitchSource: 0,
      maxLineMm: 0,
      medianLineMm: 0,
      concentricRegions: 0,
      serpentineRegions: 0,
      gapFillRegions: 0,
      traceRegions: 0,
      regionCount: plotChains.length,
      ringCount: plotChains.length,
    },
  };
}

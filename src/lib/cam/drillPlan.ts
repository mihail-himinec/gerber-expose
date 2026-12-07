import type { PlotResult } from "../gerber/types";
import type { ImageTree } from "../gerber/own/plotTypes";

import type { Layer } from "../gerber/types";
import type { SourceUnits } from "../gerber/sourceUnits";
import { mmToSourceUnits, sourceUnitsToMm } from "../gerber/sourceUnits";

import type { MachineTool } from "../machine/types";

import { drillVisitOrder } from "./boardPlan";
import type { DrillFitInfo, ExposurePlan } from "./exposure";
import { jobOriginBoundsMm } from "./exposure";
import { extractDrillHits, extractDrillHitsFromTrees, drillHitCenter, isDrillSlot, type DrillHit } from "./drillExtract";
import { buildDrillGcodeFromHits, drillHitToCircleChain, drillHitToSlotChain } from "./drillGcode";
import { buildMillDrillGcodeFromHits } from "./millDrillGcode";
import type { ExposureGcodeSettings } from "./gcode";
import type { HatchSegment } from "./hatch";
import type { EngraveChain } from "./serpentine";

interface DrillPlanSettings extends ExposureGcodeSettings {
  /** Head that performs the drill pass — decides the postprocessor. */
  tool: MachineTool;
  drillDwellMs: number;
  spotDiameterMm: number;
  /** Mill-tool peck-drill params for the mill postprocessor. */
  safeZMm?: number;
  cutDepthMm?: number;
  peckDepthMm?: number;
  plungeFeedMm?: number;
  toolDiameterMm?: number;
  spindleRpm?: number;
}

type Point = [number, number];

function hitsToMm(hits: DrillHit[], units: SourceUnits): DrillHit[] {
  if (units === "mm") {
    return hits;
  }
  return hits.map((hit) => ({
    x: sourceUnitsToMm(hit.x, units),
    y: sourceUnitsToMm(hit.y, units),
    r: sourceUnitsToMm(hit.r, units),
    x2: hit.x2 != null ? sourceUnitsToMm(hit.x2, units) : undefined,
    y2: hit.y2 != null ? sourceUnitsToMm(hit.y2, units) : undefined,
  }));
}

function flipYChains(chains: EngraveChain[]): EngraveChain[] {
  return chains.map((chain) => ({
    points: chain.points.map(([x, y]) => [x, -y] as Point),
    kind: chain.kind,
  }));
}

function travelForOrder(hits: DrillHit[], order: ArrayLike<number>): {
  hits: DrillHit[];
  travelSegments: HatchSegment[];
} {
  const ordered: DrillHit[] = [];
  const travelSegments: HatchSegment[] = [];
  for (let i = 0; i < order.length; i += 1) {
    const next = hits[order[i]];
    if (!next) {
      continue;
    }
    if (ordered.length > 0) {
      const lastC = drillHitCenter(ordered[ordered.length - 1]);
      const nextC = drillHitCenter(next);
      if (Math.hypot(nextC.x - lastC.x, nextC.y - lastC.y) >= 1e-6) {
        travelSegments.push({
          x1: lastC.x,
          y1: lastC.y,
          x2: nextC.x,
          y2: nextC.y,
        });
      }
    }
    ordered.push(next);
  }
  return { hits: ordered, travelSegments };
}

function identityHitOrder(hits: DrillHit[]): number[] {
  return hits.map((_, index) => index);
}

/** Nearest-neighbor visit order through the board kernel; input order without wasm. */
function orderHitsNearestNeighbor(hits: DrillHit[]): {
  hits: DrillHit[];
  travelSegments: HatchSegment[];
} {
  if (hits.length <= 1) {
    return { hits: [...hits], travelSegments: [] };
  }
  return travelForOrder(hits, drillVisitOrder(hits) ?? identityHitOrder(hits));
}

/** Laser drill preview: a burned disc at each hole (kind=bore). */
function laserPreviewChains(hits: DrillHit[], spotRadius: number): EngraveChain[] {
  return hits.map((hit) => {
    if (isDrillSlot(hit)) {
      return drillHitToSlotChain(hit);
    }
    const chain =
      hit.r * 2 > spotRadius * 2.2
        ? drillHitToCircleChain(hit, 24)
        : drillHitToCircleChain({ ...hit, r: Math.max(hit.r, spotRadius * 0.35) }, 12);
    return { ...chain, kind: "bore" };
  });
}

/**
 * Mill drill preview mirroring the postprocessor's real motion:
 * - hole ≤ tool → straight plunge: a filled disc of the tool radius (kind=bore).
 * - hole > tool → helical circle-milling: the tool-center circle of radius
 *   `holeR − toolR` (kind=path), stroked with the tool diameter so the swept
 *   ring reaches the hole edge.
 * - slot (G85) → tool-center line along the slot (kind=path).
 */
function millPreviewChains(hits: DrillHit[], toolRadius: number): EngraveChain[] {
  return hits.map((hit) => {
    if (isDrillSlot(hit)) {
      return { ...drillHitToSlotChain(hit), kind: "path" as const };
    }
    if (hit.r > toolRadius + 1e-6) {
      const chain = drillHitToCircleChain({ ...hit, r: hit.r - toolRadius }, 32);
      return { ...chain, kind: "path" };
    }
    const chain = drillHitToCircleChain({ ...hit, r: toolRadius }, 24);
    return { ...chain, kind: "bore" };
  });
}

/** Compare each hole (mm) against the bit: smaller → oversized, wider → circle-milled. */
function computeDrillFit(hitsMm: DrillHit[], toolDiameterMm: number): DrillFitInfo {
  const toolR = Math.max(toolDiameterMm / 2, 0.005);
  let minR = Infinity;
  let maxR = 0;
  let oversizedCount = 0;
  let milledCount = 0;

  for (const hit of hitsMm) {
    if (isDrillSlot(hit)) {
      continue;
    }
    minR = Math.min(minR, hit.r);
    maxR = Math.max(maxR, hit.r);
    if (hit.r <= toolR + 1e-3) {
      if (hit.r < toolR - 1e-3) {
        oversizedCount += 1;
      }
    } else {
      milledCount += 1;
    }
  }

  if (!Number.isFinite(minR)) {
    minR = 0;
  }
  if (!Number.isFinite(maxR)) {
    maxR = 0;
  }

  return {
    toolDiameterMm,
    minHoleMm: minR * 2,
    maxHoleMm: maxR * 2,
    holeCount: hitsMm.length,
    oversizedCount,
    milledCount,
  };
}

function flipYSegments(segments: HatchSegment[]): HatchSegment[] {
  return segments.map((segment) => ({
    x1: segment.x1,
    y1: -segment.y1,
    x2: segment.x2,
    y2: -segment.y2,
  }));
}

export function planDrillFromLayer(
  plotResult: PlotResult,
  layerId: string,
  layers: Layer[],
  sourceUnits: SourceUnits,
  settings: Partial<DrillPlanSettings>,
  /** When false, skip G-code emission (restore/overlay rebuild only). */
  includeGcode = true,
): ExposurePlan {
  const tree: ImageTree | undefined = plotResult.plotTreesById[layerId];
  if (!tree) {
    throw new Error("Слой не найден в plotResult");
  }

  // Prefer the selected file; if it's empty (common for EasyEDA *Via*.DRL), use every
  // drill layer — those purple holes on the board usually live in PTH_Through.
  let rawHits = extractDrillHits(tree);
  if (rawHits.length === 0) {
    const drillTrees = layers
      .filter((layer) => layer.type === "drill")
      .map((layer) => plotResult.plotTreesById[layer.id]);
    rawHits = extractDrillHitsFromTrees(drillTrees);
  }
  if (rawHits.length === 0) {
    throw new Error(
      "Нет отверстий в этом drill-слое (часто Via пустой — слоты/отверстия в PTH_Through)",
    );
  }

  const spotMm = settings.spotDiameterMm ?? 0.1;
  const spotRadius = mmToSourceUnits(spotMm, sourceUnits) / 2;
  const toolDiameterMm = settings.toolDiameterMm ?? 0.8;
  const toolRadiusSource = mmToSourceUnits(toolDiameterMm, sourceUnits) / 2;
  const { hits, travelSegments } = orderHitsNearestNeighbor(rawHits);
  const isMill = settings.tool === "mill";
  const plotChains = isMill
    ? millPreviewChains(hits, toolRadiusSource)
    : laserPreviewChains(hits, spotRadius);
  const displayChains = flipYChains(plotChains);
  const hitsMm = hitsToMm(hits, sourceUnits);
  const drillFit = isMill ? computeDrillFit(hitsMm, toolDiameterMm) : undefined;
  const job = includeGcode
    ? (() => {
        const originBounds = jobOriginBoundsMm(plotResult, layers, sourceUnits);
        return isMill
          ? buildMillDrillGcodeFromHits(hitsMm, {
              safeZMm: settings.safeZMm,
              cutDepthMm: settings.cutDepthMm,
              peckDepthMm: settings.peckDepthMm,
              plungeFeedMm: settings.plungeFeedMm,
              toolDiameterMm: settings.toolDiameterMm,
              spindleRpm: settings.spindleRpm,
              origin: settings.origin,
              header: settings.header,
              originBounds,
            })
          : buildDrillGcodeFromHits(hitsMm, {
              ...settings,
              spotDiameterMm: spotMm,
              originBounds,
            });
      })()
    : {
        gcode: "",
        lineCount: 0,
        segmentCount: 0,
        chainCount: plotChains.length,
        bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
      };

  return {
    toolpathChains: plotChains,
    displayChains,
    displayTraceStrokes: [],
    travelDisplaySegments: flipYSegments(travelSegments),
    engraveLineCount: hits.length,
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
      regionCount: hits.length,
      ringCount: hits.length,
    },
    drillFit,
  };
}

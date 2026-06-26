import type { PlotResult } from "@tracespace/core";

import { MM_PER_INCH } from "../viewer/units";
import { buildExposureGcode, type ExposureGcodeSettings, type GcodeJob } from "./gcode";
import { boundingBox, extractCopperPolygons } from "./extractGeometry";
import { generateHatch, type HatchSegment } from "./hatch";

export interface ExposurePlanSettings extends ExposureGcodeSettings {
  linePitch: number;
  margin: number;
}

export interface ExposurePlan {
  polygons: ReturnType<typeof extractCopperPolygons>;
  hatchSegments: HatchSegment[];
  job: GcodeJob;
}

function mmToSourceUnits(valueMm: number, units: "mm" | "in"): number {
  return units === "in" ? valueMm / MM_PER_INCH : valueMm;
}

function sourceUnitsToMm(value: number, units: "mm" | "in"): number {
  return units === "in" ? value * MM_PER_INCH : value;
}

function hatchSegmentsToMm(segments: HatchSegment[], units: "mm" | "in"): HatchSegment[] {
  if (units === "mm") {
    return segments;
  }

  return segments.map((segment) => ({
    x1: sourceUnitsToMm(segment.x1, units),
    y1: sourceUnitsToMm(segment.y1, units),
    x2: sourceUnitsToMm(segment.x2, units),
    y2: sourceUnitsToMm(segment.y2, units),
  }));
}

export function planExposureFromLayer(
  plotResult: PlotResult,
  layerId: string,
  settings: Partial<ExposurePlanSettings>,
): ExposurePlan {
  const tree = plotResult.plotTreesById[layerId];
  if (!tree) {
    throw new Error("Слой не найден в plotResult");
  }

  const units = tree.units ?? "mm";
  const linePitchMm = settings.linePitch ?? 0.08;
  const marginMm = settings.margin ?? 0;

  const polygons = extractCopperPolygons(tree);
  const bbox = boundingBox(polygons);
  const hatchSegments = generateHatch(polygons, bbox, {
    linePitch: mmToSourceUnits(linePitchMm, units),
    margin: mmToSourceUnits(marginMm, units),
  });

  const job = buildExposureGcode(hatchSegmentsToMm(hatchSegments, units), settings);

  return { polygons, hatchSegments, job };
}

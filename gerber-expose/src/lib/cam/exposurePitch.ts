import type { SourceUnits } from "../gerber/sourceUnits";
import { sourceUnitsToMm } from "../gerber/sourceUnits";
import { MM_PER_INCH } from "../viewer/units";

/** Line pitch from laser spot diameter and overlap fraction (0…0.9). */
export function pitchFromSpot(spotDiameterMm: number, overlapRatio: number): number {
  const spot = Math.max(spotDiameterMm, 0.01);
  const overlap = Math.min(Math.max(overlapRatio, 0), 0.9);
  return spot * (1 - overlap);
}

export function rasterPixelsPerUnit(dpi: number, units: SourceUnits): number {
  const safeDpi = Math.max(dpi, 40);
  return units === "in" ? safeDpi : safeDpi / 25.4;
}

/** Pixels per viewBox unit from physical board size. */
export function pixelsPerUnitFromViewBox(
  viewBox: [number, number, number, number],
  sourceUnits: SourceUnits,
  dpi: number,
): number {
  const [, , vbW] = viewBox;
  const widthMm = sourceUnitsToMm(vbW, sourceUnits);
  const widthPx = (widthMm / MM_PER_INCH) * Math.max(dpi, 40);
  return widthPx / Math.max(vbW, 1e-9);
}

export function resolveRasterPixelsPerUnit(
  viewBox: [number, number, number, number],
  sourceUnits: SourceUnits,
  rowStepSource: number,
  dpi: number,
): number {
  const fromPhysical = pixelsPerUnitFromViewBox(viewBox, sourceUnits, dpi);
  const fromPitch = rowStepSource > 0 ? 1 / rowStepSource : 1;
  return Math.max(fromPitch, fromPhysical);
}

export interface RasterGridParams {
  rowStep: number;
  spotRadius: number;
  bridgeGap: number;
  endpointBleed: number;
  pixelsPerUnit: number;
}

export function buildRasterGridParams(
  viewBox: [number, number, number, number],
  sourceUnits: SourceUnits,
  pitchSource: number,
  spotSource: number,
  dpi: number,
): RasterGridParams {
  const rowStep = Math.max(pitchSource, 1e-6);
  const spotRadius = Math.max(spotSource / 2, rowStep * 0.25);
  return {
    rowStep,
    spotRadius,
    bridgeGap: spotRadius * 0.85,
    endpointBleed: spotRadius * 0.35,
    pixelsPerUnit: resolveRasterPixelsPerUnit(viewBox, sourceUnits, rowStep, dpi),
  };
}

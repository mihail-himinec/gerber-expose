import type { SourceUnits } from "../gerber/sourceUnits";
import { viewBoxToMm } from "../gerber/sourceUnits";

/** Gerber coordinates are mm; this maps them to CSS pixels for crisp rendering. */
export const PX_PER_MM = 100;

export function mmToPx(mm: number): number {
  return mm * PX_PER_MM;
}

export function pxToMm(px: number): number {
  return px / PX_PER_MM;
}

export function boardPixelSize(
  viewBox: [number, number, number, number],
  sourceUnits: SourceUnits = "mm",
): {
  widthPx: number;
  heightPx: number;
} {
  const [, , widthMm, heightMm] = viewBoxToMm(viewBox, sourceUnits);
  return {
    widthPx: mmToPx(widthMm),
    heightPx: mmToPx(heightMm),
  };
}

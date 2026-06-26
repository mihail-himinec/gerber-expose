import { mmToPx } from "../viewer/displayScale";
import type { SourceUnits } from "../gerber/sourceUnits";
import { viewBoxToMm } from "../gerber/sourceUnits";
import type { HatchSegment } from "./hatch";

const OVERLAY_STROKE_MM = 0.15;

export function buildHatchOverlaySvg(
  viewBox: [number, number, number, number],
  sourceUnits: SourceUnits,
  segments: HatchSegment[],
): string | null {
  if (segments.length === 0) {
    return null;
  }

  const [minX, minY, width, height] = viewBox;
  const [, , widthMm, heightMm] = viewBoxToMm(viewBox, sourceUnits);
  const strokeWidth = sourceUnits === "in" ? OVERLAY_STROKE_MM / 25.4 : OVERLAY_STROKE_MM;

  const lines = segments
    .map(
      (segment) =>
        `<line x1="${segment.x1}" y1="${segment.y1}" x2="${segment.x2}" y2="${segment.y2}" />`,
    )
    .join("\n");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${width} ${height}" width="${mmToPx(widthMm)}" height="${mmToPx(heightMm)}" stroke-linecap="round" shape-rendering="geometricPrecision"><g stroke="#ff3355" fill="none" stroke-width="${strokeWidth}">${lines}</g></svg>`;
}

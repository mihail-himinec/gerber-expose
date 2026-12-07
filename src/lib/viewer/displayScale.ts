import type { SourceUnits } from "../gerber/sourceUnits";
import { viewBoxToMm } from "../gerber/sourceUnits";

/** Gerber coordinates are mm; this maps them to CSS pixels for crisp rendering. */
export const PX_PER_MM = 100;

/**
 * Longest board edge in CSS pixels. Keep well under WKWebView's ~16384 side
 * limit even with DPR 2 and CAM pad, and small enough for 8GB machines where
 * WebKit's "Graphics and Media" process mirrors every canvas into GPU memory.
 */
const MAX_BOARD_EDGE_PX = 4096;

/**
 * Cap total pixels per full-board bitmap (~16 MiB RGBA). Layer raster caches +
 * display + CAM trail used to hit multi‑GB in the GPU process at 16M px.
 */
const MAX_BOARD_PIXELS = 4_000_000;

function mmToPx(mm: number): number {
  return mm * PX_PER_MM;
}

export function pxToMm(px: number): number {
  return px / PX_PER_MM;
}

/**
 * Actual board-space CSS px per millimetre after `boardPixelSize` capping.
 * Grid, cursor, and placement must use this — not `PX_PER_MM` — so they match
 * the board bitmap and machine table overlay (`boardWidthPx / viewBoxMmWidth`).
 */
export function boardPxPerMm(
  viewBoxMm: [number, number, number, number],
  widthPx: number,
  heightPx: number,
): number {
  const widthMm = viewBoxMm[2];
  const heightMm = viewBoxMm[3];
  if (widthMm > 0 && widthPx > 0) {
    return widthPx / widthMm;
  }
  if (heightMm > 0 && heightPx > 0) {
    return heightPx / heightMm;
  }
  return PX_PER_MM;
}

/** Convert board-space pixels to millimetres using the capped bitmap scale. */
export function boardPxToMm(px: number, pxPerMm: number): number {
  return pxPerMm > 0 ? px / pxPerMm : pxToMm(px);
}

/** Clamp board backing-store size — uncapped 100 px/mm would allocate GiB on big boards. */
function capBoardPixelSize(
  widthPx: number,
  heightPx: number,
): { widthPx: number; heightPx: number } {
  if (widthPx <= 0 || heightPx <= 0) {
    return { widthPx: 1, heightPx: 1 };
  }

  let w = widthPx;
  let h = heightPx;
  const maxEdge = Math.max(w, h);

  if (maxEdge > MAX_BOARD_EDGE_PX) {
    const scale = MAX_BOARD_EDGE_PX / maxEdge;
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
  }

  if (w * h > MAX_BOARD_PIXELS) {
    const scale = Math.sqrt(MAX_BOARD_PIXELS / (w * h));
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
  }

  return { widthPx: w, heightPx: h };
}

export function boardPixelSize(
  viewBox: [number, number, number, number],
  sourceUnits: SourceUnits = "mm",
): {
  widthPx: number;
  heightPx: number;
} {
  const [, , widthMm, heightMm] = viewBoxToMm(viewBox, sourceUnits);
  return capBoardPixelSize(mmToPx(widthMm), mmToPx(heightMm));
}

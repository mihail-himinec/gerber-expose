import type { SourceUnits } from "../gerber/sourceUnits";
import { viewBoxToMm } from "../gerber/sourceUnits";

/** Gerber coordinates are mm; this maps them to CSS pixels for crisp rendering. */
export const PX_PER_MM = 100;

/**
 * Longest board edge in CSS pixels. Cap below Safari/WKWebView's ~16384px canvas
 * side limit at DPR 2, and leave room for the CAM overlay pad (120×2) so the
 * toolpath canvas can allocate in Tauri (Chrome allows larger buffers).
 */
export const MAX_BOARD_EDGE_PX = 7800;

/** Cap total pixels per full-board canvas (~64 MiB RGBA) so large panels stay bounded. */
export const MAX_BOARD_PIXELS = 16_000_000;

export function mmToPx(mm: number): number {
  return mm * PX_PER_MM;
}

export function pxToMm(px: number): number {
  return px / PX_PER_MM;
}

/** Clamp board backing-store size — uncapped 100 px/mm would allocate GiB on big boards. */
export function capBoardPixelSize(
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

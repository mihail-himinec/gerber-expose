import type { GerberProject } from "../gerber/types";
import { buildBoardScene } from "./boardScene";
import { drawBoard } from "./boardRenderer";
import { boardPixelSize } from "./displayScale";
import type { BoardViewMode } from "./viewMode";

/**
 * Offscreen board render → PNG data URL for the recent-projects gallery.
 * Reuses the live canvas renderer so previews match the real board.
 */
export function renderProjectThumbnail(
  project: GerberProject,
  viewMode: BoardViewMode,
  visibleLayerIds: Set<string>,
  maxPx = 360,
): string | null {
  const scene = buildBoardScene(project, viewMode, visibleLayerIds);
  if (scene.layers.length === 0) {
    return null;
  }

  const { widthPx, heightPx } = boardPixelSize(project.viewBox, project.sourceUnits);
  if (widthPx <= 0 || heightPx <= 0) {
    return null;
  }

  const pad = 6;
  const scale = Math.min(maxPx / widthPx, maxPx / heightPx, 1);
  const cssWidth = Math.max(1, Math.round(widthPx * scale + pad * 2));
  const cssHeight = Math.max(1, Math.round(heightPx * scale + pad * 2));

  const canvas = document.createElement("canvas");
  drawBoard(canvas, scene, {
    cssWidth,
    cssHeight,
    boardWidthPx: widthPx,
    boardHeightPx: heightPx,
    pan: { x: pad, y: pad },
    totalScale: scale,
    viewMode,
    flipHorizontal: false,
  });

  try {
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}

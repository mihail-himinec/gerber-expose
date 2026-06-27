import {
  plot,
  read,
  renderBoard,
  renderLayers,
  renderFragments,
  stringifySvg,
} from "@tracespace/core";

import { buildLayerExportSvgs, buildLayerRenderContent } from "./composeBoard";
import { detectSourceUnits } from "./sourceUnits";
import type { GerberProject } from "./types";

export async function loadGerberFiles(files: File[]): Promise<GerberProject> {
  const readResult = await read(files);
  const plotResult = plot(readResult);
  const renderLayersResult = renderLayers(plotResult);
  const boardResult = renderBoard(renderLayersResult);
  const fragments = renderFragments(plotResult);
  const viewBox = fragments.boardShapeRenderFragment.viewBox as [
    number,
    number,
    number,
    number,
  ];
  const sourceUnits = detectSourceUnits(plotResult, readResult, viewBox);

  return {
    readResult,
    plotResult,
    renderLayersResult,
    boardResult,
    layerRenderContent: buildLayerRenderContent(renderLayersResult),
    layerSvgs: buildLayerExportSvgs(renderLayersResult),
    boardTopSvg: stringifySvg(boardResult.top),
    boardBottomSvg: stringifySvg(boardResult.bottom),
    viewBox,
    sourceUnits,
  };
}

export function downloadText(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function downloadSvg(filename: string, svg: string): void {
  downloadText(filename, svg);
}

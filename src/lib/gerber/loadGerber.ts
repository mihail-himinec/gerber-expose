import {
  plot,
  read,
  renderBoard,
  renderLayers,
  renderFragments,
  stringifySvg,
} from "@tracespace/core";
import { isTauri } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { writeTextFile } from "@tauri-apps/plugin-fs";

import { buildLayerExportSvgs, buildLayerRenderContent } from "./composeBoard";
import { buildFlattenedLayersById } from "./buildFlattenedLayers";
import { detectSourceUnits } from "./sourceUnits";
import type { GerberProject } from "./types";

export type GerberLoadPhase = "reading" | "plotting" | "rendering";

async function yieldToUi(): Promise<void> {
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

export async function loadGerberFiles(
  files: File[],
  onPhase?: (phase: GerberLoadPhase) => void,
): Promise<GerberProject> {
  onPhase?.("reading");
  await yieldToUi();
  const readResult = await read(files);

  onPhase?.("plotting");
  await yieldToUi();
  const plotResult = plot(readResult);

  onPhase?.("rendering");
  await yieldToUi();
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
  const flattenedLayersById = buildFlattenedLayersById(readResult, plotResult, sourceUnits);

  return {
    readResult,
    plotResult,
    renderLayersResult,
    boardResult,
    layerRenderContent: buildLayerRenderContent(renderLayersResult),
    layerSvgs: buildLayerExportSvgs(renderLayersResult),
    boardTopSvg: stringifySvg(boardResult.top),
    boardBottomSvg: stringifySvg(boardResult.bottom),
    flattenedLayersById,
    viewBox,
    sourceUnits,
  };
}

function downloadTextInBrowser(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export async function downloadText(filename: string, content: string): Promise<void> {
  if (isTauri()) {
    const path = await save({
      defaultPath: filename,
      filters: [{ name: "G-code", extensions: ["nc", "gcode", "txt"] }],
    });
    if (!path) {
      return;
    }
    await writeTextFile(path, content);
    return;
  }

  downloadTextInBrowser(filename, content);
}

export async function downloadSvg(filename: string, svg: string): Promise<void> {
  await downloadText(filename, svg);
}

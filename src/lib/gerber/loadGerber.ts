import { isTauri } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { writeTextFile } from "@tauri-apps/plugin-fs";

import { buildFlattenedLayersById } from "./buildFlattenedLayers";
import { identifyLayers } from "./own/identifyLayers";
import { boardSize, readPlotSources, type OwnedLayer } from "./own/readPlot";
import { renderProjectPictures, viewBoxFromSize } from "./own/renderSvg";
import { detectSourceUnits } from "./sourceUnits";
import type { GerberProject, PlotResult, ReadResult } from "./types";

export type GerberLoadPhase = "reading" | "plotting" | "rendering";

async function yieldToUi(): Promise<void> {
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

/** Load Gerbers with our plotter only — no tracespace read/plot fallback. */
export async function loadGerberFiles(
  files: File[],
  onPhase?: (phase: GerberLoadPhase) => void,
): Promise<GerberProject> {
  onPhase?.("reading");
  await yieldToUi();
  const sources = await Promise.all(
    files.map(async (file) => ({ filename: file.name, text: await file.text() })),
  );
  const identities = identifyLayers(sources.map((source) => source.filename));
  const attempts = readPlotSources(sources, identities);
  if (attempts.length === 0 || attempts.some((layer) => !layer)) {
    throw new Error("Failed to load Gerber");
  }
  const owned = attempts as OwnedLayer[];

  onPhase?.("plotting");
  await yieldToUi();

  const layers = owned.map((item) => item.layer);
  const readResult: ReadResult = {
    layers,
    parseTreesById: Object.fromEntries(owned.map((item) => [item.layer.id, item.parseTree])),
  };
  const plotResult: PlotResult = {
    layers,
    plotTreesById: Object.fromEntries(owned.map((item) => [item.layer.id, item.plotTree])),
    boardShape: {
      size: boardSize(owned),
      regions: [],
      openPaths: [],
      failureReason: "noClosedRegionsFound",
    },
  };
  return finishProject(readResult, plotResult, onPhase);
}

async function finishProject(
  readResult: ReadResult,
  plotResult: PlotResult,
  onPhase?: (phase: GerberLoadPhase) => void,
): Promise<GerberProject> {
  onPhase?.("rendering");
  await yieldToUi();
  const viewBox = viewBoxFromSize(plotResult.boardShape.size);
  const sourceUnits = detectSourceUnits(plotResult, readResult, viewBox);
  const pictures = renderProjectPictures(
    readResult.layers,
    plotResult.plotTreesById,
    viewBox,
    sourceUnits,
  );
  const flattenedLayersById = buildFlattenedLayersById(readResult, plotResult, sourceUnits);

  return {
    readResult,
    plotResult,
    ...pictures,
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

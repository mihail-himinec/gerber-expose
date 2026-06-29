import fs from "fs";
import path from "path";
import { plot, read, renderBoard, renderFragments, renderLayers, stringifySvg } from "@tracespace/core";

import { buildLayerRenderContent } from "../src/lib/gerber/composeBoard";
import { composeBoardSvg } from "../src/lib/gerber/composeBoard";
import { detectSourceUnits } from "../src/lib/gerber/sourceUnits";

const sampleId = "Gerber_ColorMusic-PCB_ColorMusic-PCB_2026-06-29";
const dir = path.join(process.cwd(), "samples", sampleId);
const gerberExt = /\.(gtl|gbl|gto|gbo|gts|gbs|gko|gdl|drl|pho|gbr)$/i;
const files = fs
  .readdirSync(dir)
  .filter((n) => gerberExt.test(n))
  .map((n) => path.join(dir, n));

const readResult = await read(files);
const plotResult = plot(readResult);
const renderLayersResult = renderLayers(plotResult);
const boardResult = renderBoard(renderLayersResult);
const fragments = renderFragments(plotResult);
const viewBox = fragments.boardShapeRenderFragment.viewBox as [number, number, number, number];
const sourceUnits = detectSourceUnits(plotResult, readResult, viewBox);
const layerRenderContent = buildLayerRenderContent(renderLayersResult);

const countPaths = (svg: string) => (svg.match(/<path/gi) ?? []).length;
const countStrokes = (svg: string) => (svg.match(/stroke-width="(?!0)/gi) ?? []).length;

const lines: string[] = [`viewBox: ${viewBox.join(" ")}`, `sourceUnits: ${sourceUnits}`, ""];

for (const layer of readResult.layers) {
  const content = layerRenderContent[layer.id] ?? "";
  lines.push(
    `${(layer.type ?? "?").padEnd(11)} ${layer.side ?? "-".padEnd(5)} ${(layer.filename ?? "").slice(-28).padEnd(28)} paths=${countPaths(content)} strokeAttrs=${countStrokes(content)} len=${content.length}`,
  );
}

const visible = new Set(readResult.layers.map((l) => l.id));
const project = {
  readResult,
  plotResult,
  renderLayersResult,
  boardResult,
  layerRenderContent,
  layerSvgs: {},
  boardTopSvg: stringifySvg(boardResult.top),
  boardBottomSvg: stringifySvg(boardResult.bottom),
  flattenedLayersById: {},
  viewBox,
  sourceUnits,
};

for (const mode of ["top", "bottom"] as const) {
  const svg = composeBoardSvg(project, mode, visible);
  lines.push("");
  lines.push(`composeBoardSvg(${mode}): paths=${countPaths(svg)} strokes=${countStrokes(svg)} len=${svg.length}`);
  lines.push(`board${mode === "top" ? "Top" : "Bottom"}Svg: paths=${countPaths(mode === "top" ? project.boardTopSvg : project.boardBottomSvg)}`);
}

// bottom copper only
const bottomCopper = readResult.layers.find((l) => l.type === "copper" && l.side === "bottom");
if (bottomCopper) {
  const c = layerRenderContent[bottomCopper.id] ?? "";
  lines.push("");
  lines.push("--- bottom copper layer render sample ---");
  lines.push(c.slice(0, 2500));
}

fs.writeFileSync(path.join(process.cwd(), "colormusic-traces-debug.txt"), lines.join("\n"));
console.log("wrote colormusic-traces-debug.txt");

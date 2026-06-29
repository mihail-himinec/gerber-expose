import fs from "fs";
import path from "path";
import { plot, read, renderBoard, renderFragments, renderLayers, stringifySvg } from "@tracespace/core";

import { buildLayerRenderContent } from "../src/lib/gerber/composeBoard";
import { buildFlattenedLayersById } from "../src/lib/gerber/buildFlattenedLayers";
import { composeBoardSvg } from "../src/lib/gerber/composeBoard";
import { detectSourceUnits } from "../src/lib/gerber/sourceUnits";
import { buildBoardScene } from "../src/lib/viewer/boardScene";
import type { GerberProject } from "../src/lib/gerber/types";

const sampleId =
  "Gerber_PCB_Altitude-Pressure-Sensor-Breakout-PCB_Altitude-Pressure-Sensor-Breakout-2026-06-29_2026-06-29";
const dir = path.join(process.cwd(), "samples", sampleId);
const gerberExt = /\.(gtl|gbl|gto|gbo|gts|gbs|gtp|gbp|gko|gdl|drl|pho|gbr|txt)$/i;
const files = fs
  .readdirSync(dir)
  .filter((name) => gerberExt.test(name) && !name.endsWith(".txt"))
  .map((name) => path.join(dir, name));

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
const flattenedLayersById = buildFlattenedLayersById(readResult, plotResult, sourceUnits);
const layerRenderContent = buildLayerRenderContent(renderLayersResult);

const lines: string[] = [
  `files: ${files.length}`,
  `viewBox: ${viewBox.join(" ")}`,
  `sourceUnits: ${sourceUnits}`,
  `boardTopSvg length: ${JSON.stringify(boardResult.top).length}`,
  "",
];

for (const layer of readResult.layers) {
  const parseTree = readResult.parseTreesById[layer.id];
  const plotTree = plotResult.plotTreesById[layer.id];
  const flat = flattenedLayersById[layer.id];
  const renderLen = layerRenderContent[layer.id]?.length ?? 0;
  lines.push(
    `${(layer.type ?? "?").padEnd(12)} parse=${parseTree ? "Y" : "N"} plot=${plotTree ? "Y" : "N"} flat=${flat?.islands.length ?? "MISSING"} render=${renderLen}`,
  );
}

const project = {
  readResult,
  plotResult,
  renderLayersResult,
  boardResult,
  layerRenderContent,
  layerSvgs: {},
  boardTopSvg: stringifySvg(boardResult.top),
  boardBottomSvg: stringifySvg(boardResult.bottom),
  flattenedLayersById,
  viewBox,
  sourceUnits,
} satisfies GerberProject;

const visible = new Set(readResult.layers.map((layer) => layer.id));
for (const mode of ["top", "bottom", "layers"] as const) {
  const scene = buildBoardScene(project, mode, visible);
  const svg = scene.displaySvg ?? composeBoardSvg(project, mode, visible);
  lines.push(
    `scene ${mode}: vector=${scene.layers.length} displaySvg=${scene.displaySvg ? scene.displaySvg.length : 0} composeSvg=${svg.length}`,
  );
  if (svg.length > 0) {
    lines.push(`  svg head: ${svg.slice(0, 200).replace(/\n/g, " ")}`);
  }
}

const out = path.join(process.cwd(), "altitude-debug.txt");
fs.writeFileSync(out, lines.join("\n"));
console.log("wrote", out);

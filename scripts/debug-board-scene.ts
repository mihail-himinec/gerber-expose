import fs from "fs";
import path from "path";
import { plot, read, renderFragments, renderLayers } from "@tracespace/core";

import { buildLayerRenderContent } from "../src/lib/gerber/composeBoard";
import { buildFlattenedLayersById } from "../src/lib/gerber/buildFlattenedLayers";
import { detectSourceUnits } from "../src/lib/gerber/sourceUnits";
import { buildBoardScene } from "../src/lib/viewer/boardScene";
import type { GerberProject } from "../src/lib/gerber/types";

const sampleId = process.argv[2] ?? "Gerber_ColorMusic-PCB_ColorMusic-PCB_2026-06-29";
const dir = path.join(process.cwd(), "samples", sampleId);
const gerberExt = /\.(gtl|gbl|gto|gbo|gts|gbs|gtp|gbp|gko|gdl|drl|pho|gbr)$/i;
const files = fs
  .readdirSync(dir)
  .filter((name) => gerberExt.test(name))
  .map((name) => path.join(dir, name));

const readResult = await read(files);
const plotResult = plot(readResult);
const renderLayersResult = renderLayers(plotResult);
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

const lines: string[] = [`viewBox: ${viewBox.join(" ")}`, ""];
for (const layer of readResult.layers) {
  const flattened = flattenedLayersById[layer.id];
  const renderLen = layerRenderContent[layer.id]?.length ?? 0;
  lines.push(
    `${(layer.type ?? "?").padEnd(12)} ${(layer.filename ?? layer.id).slice(-36).padEnd(36)} flat=${flattened?.islands.length ?? "MISSING"} render=${renderLen}`,
  );
}

const visible = new Set(readResult.layers.map((layer) => layer.id));
const project = {
  readResult,
  plotResult,
  renderLayersResult,
  boardResult: {} as GerberProject["boardResult"],
  layerRenderContent,
  layerSvgs: {},
  boardTopSvg: "",
  boardBottomSvg: "",
  flattenedLayersById,
  viewBox,
  sourceUnits,
} satisfies GerberProject;

for (const mode of ["top", "bottom", "layers"] as const) {
  const scene = buildBoardScene(project, mode, visible);
  lines.push(`scene ${mode}: ${scene.layers.length} vector layers`);
}

const out = path.join(process.cwd(), "board-scene-debug.txt");
fs.writeFileSync(out, lines.join("\n"));
console.log("wrote", out);

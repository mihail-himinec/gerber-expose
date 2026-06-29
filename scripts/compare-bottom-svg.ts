import fs from "fs";
import path from "path";
import { plot, read, renderBoard, renderFragments, renderLayers, stringifySvg } from "@tracespace/core";
import { composeBoardSvg } from "../src/lib/gerber/composeBoard";
import { buildLayerRenderContent } from "../src/lib/gerber/composeBoard";
import { detectSourceUnits } from "../src/lib/gerber/sourceUnits";

const sampleId = "Gerber_ColorMusic-PCB_ColorMusic-PCB_2026-06-29";
const dir = path.join(process.cwd(), "samples", sampleId);
const files = fs.readdirSync(dir).filter((n) => /\.(gtl|gbl|gto|gbo|gts|gbs|gko|gdl|drl)$/i.test(n)).map((n) => path.join(dir, n));
const readResult = await read(files);
const plotResult = plot(readResult);
const renderLayersResult = renderLayers(plotResult);
const boardResult = renderBoard(renderLayersResult);
const fragments = renderFragments(plotResult);
const viewBox = fragments.boardShapeRenderFragment.viewBox as [number, number, number, number];
const sourceUnits = detectSourceUnits(plotResult, readResult, viewBox);
const layerRenderContent = buildLayerRenderContent(renderLayersResult);
const visible = new Set(readResult.layers.map((l) => l.id));

const project = {
  readResult, plotResult, renderLayersResult, boardResult, layerRenderContent,
  layerSvgs: {}, boardTopSvg: stringifySvg(boardResult.top), boardBottomSvg: stringifySvg(boardResult.bottom),
  flattenedLayersById: {}, viewBox, sourceUnits,
};

const composite = composeBoardSvg(project, "bottom", visible);
const stacked = composeBoardSvg(project, "bottom", visible, {}, { allowComposite: false });

const maskLayer = readResult.layers.find((l) => l.filename?.includes("BottomSolder"));
const copperLayer = readResult.layers.find((l) => l.filename?.includes("BottomLayer"));

fs.writeFileSync("colormusic-bottom-stacked.svg", stacked);
fs.writeFileSync("colormusic-mask-sample.txt", maskLayer ? layerRenderContent[maskLayer.id].slice(0, 1500) : "none");
fs.writeFileSync("colormusic-copper-stroke-paths.txt", 
  (copperLayer ? layerRenderContent[copperLayer.id] : "").split("</path>").filter(p => p.includes('fill="none"') || p.includes("stroke")).slice(0,3).join("</path>\n") || "none"
);

console.log({ compositeLen: composite.length, stackedLen: stacked.length, hasStrokeNone: stacked.includes('fill="none"'), hasOpacity08: stacked.includes('opacity="0.8"') });

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot, renderLayers } from "@tracespace/core";
import type { Element } from "hast";

import { extractFillRegionsFromRender } from "../src/lib/cam/extractRenderGeometry.ts";
import { buildHatchExposureFill } from "../src/lib/cam/exposureFillHatch.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const filePaths = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(filePaths);
const plotResult = plot(readResult);
const renderResult = renderLayers(plotResult);
const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.45), "in");
const params = buildExposureCamParams(pitch, mmToSourceUnits(0.1, "in"));

for (const layer of readResult.layers.filter(
  (item) => item.type === "silkscreen" || item.type === "copper",
)) {
  const tree = plotResult.plotTreesById[layer.id];
  const render = renderResult.rendersById[layer.id] as Element;
  const regions = extractFillRegionsFromRender(render);
  const evenOdd = regions.filter((region) => region.evenOdd).length;
  const fill = buildHatchExposureFill(render, tree, params, 0);
  console.log(layer.filename, {
    regions: regions.length,
    evenOddRegions: evenOdd,
    traceRegions: fill.traceRegions,
    serpentineRegions: fill.serpentineRegions,
    outlineChains: fill.ringCount,
    chains: fill.chains.length,
  });
}

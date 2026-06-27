import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot, renderLayers } from "@tracespace/core";
import type { Element } from "hast";

import { pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { buildRenderVectorFill } from "../src/lib/cam/renderVectorFill.ts";
import { detectSourceUnitsByPhysicalSize, mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const filePaths = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(filePaths);
const plotResult = plot(readResult);
const renderLayersResult = renderLayers(plotResult);
const top = readResult.layers.find((layer) => layer.type === "copper" && layer.side === "top")!;
const render = renderLayersResult.rendersById[top.id] as Element;
const viewBox: [number, number, number, number] = [0, -3.92, 3.92, 3.92];
const units = detectSourceUnitsByPhysicalSize(viewBox);
const pitchMm = pitchFromSpot(0.1, 0.45);
const pitch = mmToSourceUnits(pitchMm, units);
const spot = mmToSourceUnits(0.1, units);

const t0 = performance.now();
const fill = buildRenderVectorFill(render, pitch, spot / 2, 0);
const ms = (performance.now() - t0).toFixed(0);

let totalPts = 0;
for (const chain of fill.chains) {
  totalPts += chain.points.length;
}

console.log({
  ms,
  units,
  pitchMm,
  primitives: fill.primitiveCount,
  concentric: fill.concentricRegions,
  raster: fill.rasterRegions,
  chains: fill.chains.length,
  totalPts,
  rasterSegs: fill.segments.length,
});

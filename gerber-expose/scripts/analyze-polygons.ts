import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { buildExposureRegions } from "../src/lib/cam/copperRegions.ts";
import { extractLayerPolygonsFromPlot } from "../src/lib/cam/extractGeometry.ts";
import { pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const filePaths = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(filePaths);
const plotResult = plot(readResult);
const top = readResult.layers.find((layer) => layer.type === "copper" && layer.side === "top")!;
const tree = plotResult.plotTreesById[top.id];

const raw = extractLayerPolygonsFromPlot(tree);
const pitchIn = pitchFromSpot(0.1, 0.45) / 25.4;
const regions = buildExposureRegions(raw, pitchIn);

console.log({
  rawPolygons: raw.length,
  fillRegions: regions.length,
  pitchIn,
});

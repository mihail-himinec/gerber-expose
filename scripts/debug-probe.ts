import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { buildLayerModel, flattenLayerModel } from "../src/lib/layer/index.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { extractExposureElements } from "../src/lib/cam/exposureElements.ts";
import { polygonArea } from "../src/lib/cam/clipperGeom.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sampleName = process.argv[2] ?? "Altitude-Pressure-Sensor-Breakout";
const samplePath = path.join(__dirname, "../samples", sampleName);

const files = fs
  .readdirSync(samplePath)
  .filter((name) => /\.(g[a-z0-9]+|drl|xln|txt)$/i.test(name) && !name.startsWith("."))
  .filter((name) => !/^(how-to|readme)/i.test(name))
  .map((name) => path.join(samplePath, name));

const readResult = await read(files);
const plotResult = plot(readResult);
const copper = readResult.layers.find((l) => l.type === "copper" && l.side === "top")!;
const parseTree = readResult.parseTreesById[copper.id];
const plotTree = plotResult.plotTreesById[copper.id];

const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.3), "mm");
const params = buildExposureCamParams(pitch, mmToSourceUnits(0.1, "mm"));
const model = buildLayerModel(copper.id, parseTree, plotTree, pitch);
const flattened = flattenLayerModel(model, pitch);

const elements = extractExposureElements(plotTree, pitch);
const byKind = { trace: 0, pad: 0, pour: 0 };
for (const el of elements) byKind[el.kind] += 1;

const bySource = new Map<string, { count: number; area: number }>();
for (const island of flattened.islands) {
  const area = island.contours.reduce((sum, c) => sum + polygonArea(c), 0);
  const prev = bySource.get(island.source) ?? { count: 0, area: 0 };
  prev.count += 1;
  prev.area += area;
  bySource.set(island.source, prev);
}

console.log({
  elements: byKind,
  islands: flattened.islands.length,
  bounds: flattened.bounds,
  bySource: Object.fromEntries(bySource),
});

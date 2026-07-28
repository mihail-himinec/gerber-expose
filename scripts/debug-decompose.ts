import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { cleanMergedPolygons, offsetPolygons } from "../src/lib/cam/clipperGeom.ts";
import { extractLayerPolygonsFromPlot, polygonMinDimension } from "../src/lib/cam/extractGeometry.ts";
import { pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import {
  hasConcaveVertices,
  maxScanlineIntervalCount,
} from "../src/lib/cam/polygonTopology.ts";
import { decomposeRegionAtNecks } from "../src/lib/cam/regionDecompose.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples/clockblock");
const filePaths = fs
  .readdirSync(samplesDir)
  .filter((name) => !name.startsWith("."))
  .map((name) => path.join(samplesDir, name));

const readResult = await read(filePaths);
const plotResult = plot(readResult);
const top = readResult.layers.find((layer) => layer.type === "copper" && layer.side === "top")!;
const tree = plotResult.plotTreesById[top.id];

const raw = extractLayerPolygonsFromPlot(tree);
const merged = cleanMergedPolygons(raw);
const pitchIn = pitchFromSpot(0.1, 0.45) / 25.4;

let complexCount = 0;
let splitCandidates = 0;

for (const polygon of merged) {
  const concave = hasConcaveVertices(polygon);
  const intervals = maxScanlineIntervalCount(polygon, pitchIn);
  if (concave || intervals > 1) {
    complexCount += 1;
    for (const factor of [0.75, 1.1, 1.6, 2.2, 3.0]) {
      const shrunk = offsetPolygons([polygon], -pitchIn * factor);
      if (shrunk.length > 1) {
        splitCandidates += 1;
        console.log("splittable", {
          factor,
          parts: shrunk.length,
          intervals,
          concave,
          verts: polygon.length,
        });
        break;
      }
    }
  }
}

let decomposedParts = 0;
for (const polygon of merged) {
  const parts = decomposeRegionAtNecks(polygon, pitchIn);
  decomposedParts += parts.length;
}

console.log({
  sample: "clockblock",
  raw: raw.length,
  merged: merged.length,
  complexCount,
  splitCandidates,
  decomposedParts,
  thinMerged: merged.filter((p) => polygonMinDimension(p) < pitchIn * 2).length,
});

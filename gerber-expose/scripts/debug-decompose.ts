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
const samplesDir = path.join(__dirname, "../samples");
const filePaths = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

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

console.log({
  merged: merged.length,
  complexCount,
  splitCandidates,
  pitchIn,
});

const worst = merged
  .map((p) => ({ p, n: maxScanlineIntervalCount(p, pitchIn) }))
  .sort((a, b) => b.n - a.n)[0];

if (worst) {
  const minDim = polygonMinDimension(worst.p);
  console.log("worst minDim:", minDim, "inches?", minDim * 25.4, "mm");
  for (const d of [minDim * 0.3, minDim * 0.45, minDim * 0.6, pitchIn * 5, pitchIn * 10]) {
    const shrunk = offsetPolygons([worst.p], -d);
    console.log("  erosion", d.toFixed(6), "→ parts", shrunk.length);
  }
  const parts = decomposeRegionAtNecks(worst.p, pitchIn);
  console.log("worst region intervals:", worst.n, "decomposed into:", parts.length);
}

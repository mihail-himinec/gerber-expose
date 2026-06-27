import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { extractExposureGeometry } from "../src/lib/cam/copperRegions.ts";
import { pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import {
  extractLayerPolygonsFromPlot,
  polygonAspectRatio,
  polygonMinDimension,
} from "../src/lib/cam/extractGeometry.ts";
import { polygonArea } from "../src/lib/cam/clipperGeom.ts";
import { hasConcaveVertices, maxScanlineIntervalCount } from "../src/lib/cam/polygonTopology.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const filePaths = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(filePaths);
const plotResult = plot(readResult);
const top = readResult.layers.find((layer) => layer.type === "copper" && layer.side === "top")!;
const tree = plotResult.plotTreesById[top.id];
const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.3), "in");
const spot = mmToSourceUnits(0.1, "in");

const raw = extractLayerPolygonsFromPlot(tree);
const islands = extractExposureGeometry(tree, pitch).plotPolygons;

let thinTraces = 0;
let pads = 0;
let pours = 0;
let concave = 0;
let multiLobe = 0;

for (const poly of islands) {
  const minDim = polygonMinDimension(poly);
  const aspect = polygonAspectRatio(poly);
  const area = polygonArea(poly);

  if (minDim < spot * 2.5) {
    thinTraces += 1;
  } else if (aspect < 2.5 && minDim > pitch * 3) {
    pads += 1;
  } else {
    pours += 1;
  }

  if (hasConcaveVertices(poly)) concave += 1;
  if (maxScanlineIntervalCount(poly, pitch) > 1) multiLobe += 1;
}

console.log({
  rawPrimitives: raw.length,
  islandsAfterDecompose: islands.length,
  thinTraces: `${thinTraces} (minDim < ${(spot * 2.5 * 25.4).toFixed(2)}mm)`,
  pads: `${pads} (compact, aspect<2.5)`,
  pours: `${pours} (elongated/wide)`,
  concave,
  multiLobe,
});

// Typical trace width in sample
const minDims = islands.map(polygonMinDimension).sort((a, b) => a - b);
console.log("minDim percentiles (in):", {
  p10: minDims[Math.floor(minDims.length * 0.1)],
  p50: minDims[Math.floor(minDims.length * 0.5)],
  p90: minDims[Math.floor(minDims.length * 0.9)],
});

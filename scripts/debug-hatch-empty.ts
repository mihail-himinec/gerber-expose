import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";
import { IMAGE_PATH } from "@tracespace/plotter";

import { unionPolygons } from "../src/lib/cam/clipperGeom.ts";
import { extractExposureElements } from "../src/lib/cam/exposureElements.ts";
import {
  boundingBox,
  extractLayerPolygonsFromPlot,
  pathSubchainsFromSegments,
  polygonMinDimension,
} from "../src/lib/cam/extractGeometry.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { generateHatch } from "../src/lib/cam/hatch.ts";
import { isComplexFillRegion } from "../src/lib/cam/polygonTopology.ts";
import { decomposeRegionAtNecks } from "../src/lib/cam/regionDecompose.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples/clockblock");
const filePaths = fs
  .readdirSync(samplesDir)
  .filter((name) => !name.startsWith("."))
  .map((name) => path.join(samplesDir, name));

const readResult = await read(filePaths);
const plotResult = plot(readResult);
const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.45), "in");
const params = buildExposureCamParams(pitch, mmToSourceUnits(0.1, "in"));

const layer = readResult.layers.find((item) => item.type === "copper" && item.side === "top")!;
const tree = plotResult.plotTreesById[layer.id];
const raw = extractLayerPolygonsFromPlot(tree);
const united = unionPolygons(raw.filter((polygon) => polygon.length >= 3));

const regions: typeof united = [];
for (const polygon of united) {
  if (isComplexFillRegion(polygon, pitch)) {
    regions.push(...decomposeRegionAtNecks(polygon, pitch));
  } else {
    regions.push(polygon);
  }
}

let empty = 0;
let emptyThin: Array<{ minDim: number; area: number; segs: number }> = [];

for (const region of regions) {
  const parts = decomposeRegionAtNecks(region, params.rowStep);
  let segs = 0;
  for (const part of parts) {
    const bb = boundingBox([part]);
    segs += generateHatch([part], bb, {
      linePitch: params.rowStep,
      margin: 0,
    }).length;
  }
  if (segs === 0) {
    empty += 1;
    const bb = boundingBox([region]);
    emptyThin.push({
      minDim: polygonMinDimension(region),
      area: (bb.maxX - bb.minX) * (bb.maxY - bb.minY),
      segs,
    });
  }
}

console.log({ raw: raw.length, united: united.length, regions: regions.length, emptyRegions: empty });
console.log("empty samples:", emptyThin.slice(0, 15));

const traceWidths = new Set<number>();
for (const graphic of tree.children) {
  if (graphic.type !== IMAGE_PATH) continue;
  traceWidths.add(graphic.width);
}
console.log("path widths:", [...traceWidths].sort((a, b) => a - b));

const elements = extractExposureElements(tree, pitch);
for (const element of elements.filter((item) => item.kind === "trace")) {
  const bb = boundingBox([element.centerline]);
  console.log("trace", {
    width: element.width,
    closed: element.closed,
    points: element.centerline.length,
    minDim: Math.min(bb.maxX - bb.minX, bb.maxY - bb.minY).toFixed(4),
    maxDim: Math.max(bb.maxX - bb.minX, bb.maxY - bb.minY).toFixed(4),
  });
}

for (const graphic of tree.children) {
  if (graphic.type !== IMAGE_PATH) continue;
  const subchains = pathSubchainsFromSegments(graphic.segments).filter((chain) => chain.length >= 2);
  console.log("path graphic", {
    width: graphic.width,
    subchains: subchains.length,
  });
}

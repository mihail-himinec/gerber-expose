import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { polygonArea as clipperPolygonArea } from "../src/lib/cam/clipperGeom.ts";
import { extractExposureGeometry } from "../src/lib/cam/copperRegions.ts";
import { polygonMinDimension } from "../src/lib/cam/extractGeometry.ts";
import { resolveRegionStrategy } from "../src/lib/cam/fillStrategy.ts";
import { pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";
import {
  hasConcaveVertices,
  maxScanlineIntervalCount,
} from "../src/lib/cam/polygonTopology.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const filePaths = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(filePaths);
const plotResult = plot(readResult);
const top = readResult.layers.find((layer) => layer.type === "copper" && layer.side === "top")!;
const tree = plotResult.plotTreesById[top.id];
const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.45), "in");
const { svgPolygons } = extractExposureGeometry(tree, pitch);

let concentric = 0;
let raster = 0;
const reasons = { tiny: 0, concave: 0, multiLobe: 0 };

for (const polygon of svgPolygons) {
  const strategy = resolveRegionStrategy(polygon, "auto", pitch);
  if (strategy === "concentric") {
    concentric += 1;
    continue;
  }

  raster += 1;
  const area = clipperPolygonArea(polygon);
  const minDim = polygonMinDimension(polygon);
  const minArea = pitch * pitch * 4;
  if (area < minArea || minDim < pitch * 1.5) {
    reasons.tiny += 1;
  } else if (hasConcaveVertices(polygon)) {
    reasons.concave += 1;
  } else if (maxScanlineIntervalCount(polygon, pitch) > 1) {
    reasons.multiLobe += 1;
  }
}

console.log({ total: svgPolygons.length, concentric, raster, reasons });

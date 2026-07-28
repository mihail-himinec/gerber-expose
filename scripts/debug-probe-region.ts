/**
 * Probe elements/islands in a bbox region.
 * Usage: npx tsx scripts/debug-probe-region.ts <sample> <x0> <y0> <x1> <y1>
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { buildLayerModel, flattenLayerModel } from "../src/lib/layer/index.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";
import { boundingBox } from "../src/lib/cam/extractGeometry.ts";
import { padShapeToPolygon } from "../src/lib/cam/exposureElements.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const [sampleName, x0s, y0s, x1s, y1s] = process.argv.slice(2);
const [x0, y0, x1, y1] = [x0s, y0s, x1s, y1s].map(Number);
const samplePath = path.join(__dirname, "../samples", sampleName);

const files = fs
  .readdirSync(samplePath)
  .filter((name) => {
    if (name.startsWith(".")) return false;
    const lower = name.toLowerCase();
    if (lower.startsWith("how-to") || lower.startsWith("readme")) return false;
    return /\.(g[a-z0-9]+|drl|xln|txt)$/i.test(name);
  })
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

const hit = (bb: { minX: number; minY: number; maxX: number; maxY: number }) =>
  bb.minX <= x1 && bb.maxX >= x0 && bb.minY <= y1 && bb.maxY >= y0;

console.log(`probe region (${x0},${y0})-(${x1},${y1}), spotRadius=${params.spotRadius}, pitch=${params.rowStep}`);

for (const el of model.elements) {
  if (el.kind === "trace") {
    const bb = boundingBox([el.centerline]);
    if (hit(bb)) {
      console.log(
        `trace width=${el.width.toFixed(4)} closed=${el.closed} pts=${el.centerline.length} bbox=(${bb.minX.toFixed(2)},${bb.minY.toFixed(2)})-(${bb.maxX.toFixed(2)},${bb.maxY.toFixed(2)})`,
      );
    }
  } else if (el.kind === "pad") {
    const poly = padShapeToPolygon(el.shape);
    const bb = boundingBox([poly]);
    if (hit(bb)) {
      console.log(`pad bbox=(${bb.minX.toFixed(2)},${bb.minY.toFixed(2)})-(${bb.maxX.toFixed(2)},${bb.maxY.toFixed(2)})`);
    }
  } else if (el.kind === "pour") {
    const bb = boundingBox(el.contours);
    if (hit(bb)) {
      console.log(`pour contours=${el.contours.length} bbox=(${bb.minX.toFixed(2)},${bb.minY.toFixed(2)})-(${bb.maxX.toFixed(2)},${bb.maxY.toFixed(2)})`);
    }
  }
}

for (const island of flattened.islands) {
  const bb = boundingBox(island.contours);
  if (hit(bb)) {
    console.log(
      `island source=${island.source} contours=${island.contours.length} evenOdd=${island.evenOdd} bbox=(${bb.minX.toFixed(2)},${bb.minY.toFixed(2)})-(${bb.maxX.toFixed(2)},${bb.maxY.toFixed(2)})`,
    );
  }
}

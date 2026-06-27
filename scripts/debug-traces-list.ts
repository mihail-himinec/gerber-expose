import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { extractExposureElements } from "../src/lib/cam/exposureElements.ts";
import { generateTraceFill } from "../src/lib/cam/traceFill.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const filePaths = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(filePaths);
const plotResult = plot(readResult);
const top = readResult.layers.find((layer) => layer.type === "copper" && layer.side === "top")!;
const tree = plotResult.plotTreesById[top.id];

const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.3), "in");
const params = buildExposureCamParams(pitch, mmToSourceUnits(0.1, "in"));
const elements = extractExposureElements(tree, pitch);

console.log("=== TRACES (IMAGE_PATH) ===");
elements.forEach((el, i) => {
  if (el.kind !== "trace") return;
  const chains = generateTraceFill(el.centerline, el.width, params, el.closed);
  const segs = chains.reduce((s, c) => s + Math.max(0, c.points.length - 1), 0);
  let clen = 0;
  for (let j = 1; j < el.centerline.length; j++) {
    clen += Math.hypot(
      el.centerline[j][0] - el.centerline[j - 1][0],
      el.centerline[j][1] - el.centerline[j - 1][1],
    );
  }
  console.log({
    i,
    widthIn: el.width,
    widthMm: (el.width * 25.4).toFixed(3),
    centerlinePts: el.centerline.length,
    centerlineLenIn: clen.toFixed(4),
    chains: chains.length,
    segments: segs,
    start: el.centerline[0],
    end: el.centerline[el.centerline.length - 1],
  });
});

console.log("\n=== PADS sample ===");
let pi = 0;
for (const el of elements) {
  if (el.kind === "pad" && pi < 3) {
    console.log(el.shape);
    pi += 1;
  }
}

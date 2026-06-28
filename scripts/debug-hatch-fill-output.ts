import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";
import { IMAGE_PATH } from "@tracespace/plotter";

import { bufferOpenPolyline } from "../src/lib/cam/clipperGeom.ts";
import { buildHatchExposureFill } from "../src/lib/cam/exposureFillHatch.ts";
import { pathSubchainsFromSegments } from "../src/lib/cam/extractGeometry.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { countEngraveLines } from "../src/lib/cam/serpentine.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const filePaths = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(filePaths);
const plotResult = plot(readResult);
const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.45), "in");
const params = buildExposureCamParams(pitch, mmToSourceUnits(0.1, "in"));

const layer = readResult.layers.find((item) => item.type === "copper" && item.side === "top")!;
const tree = plotResult.plotTreesById[layer.id];
const fill = buildHatchExposureFill(tree, params, 0);

let traceGraphicChains = 0;
for (const graphic of tree.children) {
  if (graphic.type !== IMAGE_PATH) continue;
  const half = graphic.width / 2;
  for (const sub of pathSubchainsFromSegments(graphic.segments).filter((c) => c.length >= 2)) {
    for (const poly of bufferOpenPolyline(sub, half)) {
      // rough: count chains whose first point inside poly bbox center
      traceGraphicChains += 1;
    }
  }
}

console.log({
  fillChains: fill.chains.length,
  engrave: countEngraveLines(fill.chains),
  serpentineRegions: fill.serpentineRegions,
  bufferedTracePolys: traceGraphicChains,
});

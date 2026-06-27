import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { buildExposureFill } from "../src/lib/cam/exposureFill.ts";
import { buildRasterGridParams } from "../src/lib/cam/exposurePitch.ts";
import { pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";
import { countEngraveLines } from "../src/lib/cam/serpentine.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const filePaths = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(filePaths);
const plotResult = plot(readResult);
const top = readResult.layers.find((layer) => layer.type === "copper" && layer.side === "top")!;
const tree = plotResult.plotTreesById[top.id];

const viewBox: [number, number, number, number] = [0, -3.92, 3.92, 3.92];
const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.45), "in");
const spot = mmToSourceUnits(0.1, "in");
const params = buildRasterGridParams(viewBox, "in", pitch, spot, 800);

const emptyMask = {
  grid: new Uint8Array(1),
  width: 1,
  height: 1,
  minX: viewBox[0],
  minY: viewBox[1],
  maxX: viewBox[0] + viewBox[2],
  maxY: viewBox[1] + viewBox[3],
  pixelsPerUnit: params.pixelsPerUnit,
  filledPixels: 0,
};

const fill = buildExposureFill(tree, emptyMask, params, {
  hatchAngleDeg: 0,
  hatchPasses: 1,
});

console.log({
  concentric: fill.concentricRegions,
  serpentine: fill.serpentineRegions,
  gapFill: fill.gapFillRegions,
  chains: fill.chains.length,
  travel: fill.travelSegments.length,
  engraveLines: countEngraveLines(fill.chains),
});

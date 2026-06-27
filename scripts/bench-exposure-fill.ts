import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { buildExposureFill } from "../src/lib/cam/exposureFill.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";
import { countEngraveLines } from "../src/lib/cam/serpentine.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const filePaths = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(filePaths);
const plotResult = plot(readResult);
const top = readResult.layers.find((layer) => layer.type === "copper" && layer.side === "top")!;
const tree = plotResult.plotTreesById[top.id];

const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.45), "in");
const spot = mmToSourceUnits(0.1, "in");
const params = buildExposureCamParams(pitch, spot);

const fill = buildExposureFill(tree, params);

console.log({
  elementCounts: fill.elementCounts,
  concentric: fill.concentricRegions,
  serpentine: fill.serpentineRegions,
  traces: fill.traceRegions,
  regions: fill.regionCount,
  rings: fill.ringCount,
  chains: fill.chains.length,
  travel: fill.travelSegments.length,
  engraveLines: countEngraveLines(fill.chains),
});

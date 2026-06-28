import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";
import { IMAGE_PATH } from "@tracespace/plotter";

import { extractHatchGroupsFromPlot } from "../src/lib/cam/extractGeometry.ts";
import { pathSubchainsFromSegments } from "../src/lib/cam/extractGeometry.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const filePaths = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(filePaths);
const plotResult = plot(readResult);
const gto = readResult.layers.find((layer) => layer.filename.includes("TopSilk"))!;
const tree = plotResult.plotTreesById[gto.id];

const groups = extractHatchGroupsFromPlot(tree);
const multiContour = groups.filter((group) => group.length > 1);

console.log({
  graphics: tree.children.length,
  hatchGroups: groups.length,
  multiContourGroups: multiContour.length,
});

multiContour.sort((a, b) => b.length - a.length);
console.log("top multi-contour:", multiContour.slice(0, 8).map((g) => g.length));

let pathGraphics = 0;
let maxSubchains = 0;
for (const graphic of tree.children) {
  if (graphic.type !== IMAGE_PATH) continue;
  pathGraphics += 1;
  const sub = pathSubchainsFromSegments(graphic.segments).filter((c) => c.length >= 2);
  maxSubchains = Math.max(maxSubchains, sub.length);
}

console.log({ pathGraphics, maxSubchainsPerGraphic: maxSubchains });

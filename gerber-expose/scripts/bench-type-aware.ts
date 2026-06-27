import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { buildExposureFill } from "../src/lib/cam/exposureFill.ts";
import { countElementsByKind, extractExposureElements } from "../src/lib/cam/exposureElements.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { segmentInsidePolygon } from "../src/lib/cam/polygonTopology.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";
import { extractExposureGeometry } from "../src/lib/cam/copperRegions.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const filePaths = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(filePaths);
const plotResult = plot(readResult);
const top = readResult.layers.find((layer) => layer.type === "copper" && layer.side === "top")!;
const tree = plotResult.plotTreesById[top.id];

const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.3), "in");
const spot = mmToSourceUnits(0.1, "in");
const params = buildExposureCamParams(pitch, spot);

const elements = extractExposureElements(tree, pitch);
const fill = buildExposureFill(tree, params);
const { plotPolygons } = extractExposureGeometry(tree, pitch);

let badSegments = 0;
for (const region of plotPolygons) {
  for (const chain of fill.chains) {
    for (let i = 1; i < chain.points.length; i += 1) {
      const a = chain.points[i - 1];
      const b = chain.points[i];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as [number, number];
      if (!segmentInsidePolygon(a, b, region, 8)) {
        badSegments += 1;
      }
    }
  }
}

console.log({
  elements: countElementsByKind(elements),
  fill: fill.elementCounts,
  concentric: fill.concentricRegions,
  serpentine: fill.serpentineRegions,
  traces: fill.traceRegions,
  chains: fill.chains.length,
  rings: fill.ringCount,
  badSegments,
});

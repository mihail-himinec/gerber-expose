import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { extractExposureElements } from "../src/lib/cam/exposureElements.ts";
import { bufferOpenPolyline } from "../src/lib/cam/clipperGeom.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { segmentInsidePolygon } from "../src/lib/cam/polygonTopology.ts";
import { generateTraceFill } from "../src/lib/cam/traceFill.ts";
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
const params = buildExposureCamParams(pitch, spot);

const plotElements = extractExposureElements(tree, pitch);

let outsideTrace = 0;
let totalTraceSegs = 0;

for (let ti = 0; ti < plotElements.length; ti += 1) {
  const el = plotElements[ti];
  if (el.kind !== "trace") continue;

  const loop = el.closed ? [...el.centerline, el.centerline[0]] : el.centerline;
  const corridor = bufferOpenPolyline(loop, Math.max(el.width / 2, 0.005))[0];
  if (!corridor) continue;

  const chains = generateTraceFill(el.centerline, el.width, params, el.closed);
  for (const chain of chains) {
    for (let i = 1; i < chain.points.length; i += 1) {
      totalTraceSegs += 1;
      if (!segmentInsidePolygon(chain.points[i - 1], chain.points[i], corridor, 10)) {
        outsideTrace += 1;
      }
    }
  }
}

console.log({ outsideTrace, totalTraceSegs });

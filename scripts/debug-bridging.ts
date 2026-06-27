import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { buildExposureFill } from "../src/lib/cam/exposureFill.ts";
import { extractExposureGeometry } from "../src/lib/cam/copperRegions.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { generateConcentricFill } from "../src/lib/cam/concentric.ts";
import { pointInsidePolygon, segmentInsidePolygon } from "../src/lib/cam/polygonTopology.ts";
import { simplifyRdp } from "../src/lib/cam/simplifyPolygon.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";
import type { Point } from "../src/lib/cam/extractGeometry.ts";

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

const { plotPolygons } = extractExposureGeometry(tree, params.rowStep);
const fill = buildExposureFill(tree, params);

let badSegments = 0;
let badPoints = 0;
let totalSegments = 0;
let rdpInflated = 0;

for (let ri = 0; ri < plotPolygons.length; ri += 1) {
  const region = plotPolygons[ri];
  const prepared = simplifyRdp(region, Math.max(params.rowStep * 0.08, 1e-6), true);

  for (let i = 0; i < prepared.length; i += 1) {
    const p = prepared[i];
    if (!pointInsidePolygon(p, region)) {
      rdpInflated += 1;
      break;
    }
  }

  const { ringGroups } = generateConcentricFill(prepared, {
    pitch: params.rowStep,
    margin: 0,
    spotRadius: params.spotRadius,
    clipParent: region,
  });

  for (const group of ringGroups) {
    for (const chain of group) {
      for (let i = 1; i < chain.points.length; i += 1) {
        totalSegments += 1;
        const a = chain.points[i - 1];
        const b = chain.points[i];
        const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

        if (!segmentInsidePolygon(a, b, region, 12)) {
          badSegments += 1;
          if (badSegments <= 5) {
            console.log("bad segment", { ri, a, b, mid, inPrepared: pointInsidePolygon(mid, prepared) });
          }
        }
        if (!pointInsidePolygon(mid, region)) {
          badPoints += 1;
        }
      }
    }
  }
}

console.log({
  regions: plotPolygons.length,
  chains: fill.chains.length,
  totalSegments,
  badSegments,
  badPoints,
  rdpRegionsWithPointsOutsideOriginal: rdpInflated,
});

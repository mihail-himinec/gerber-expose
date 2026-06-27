import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { extractExposureGeometry } from "../src/lib/cam/copperRegions.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { generateConcentricFill } from "../src/lib/cam/concentric.ts";
import { pointInsidePolygon, hasConcaveVertices, maxScanlineIntervalCount } from "../src/lib/cam/polygonTopology.ts";
import { simplifyRdp } from "../src/lib/cam/simplifyPolygon.ts";
import { polygonMinDimension } from "../src/lib/cam/extractGeometry.ts";
import { polygonArea } from "../src/lib/cam/clipperGeom.ts";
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

const { plotPolygons } = extractExposureGeometry(tree, params.rowStep);
const ri = 8;
const region = plotPolygons[ri];
const prepared = simplifyRdp(region, Math.max(params.rowStep * 0.08, 1e-6), true);

console.log({
  ri,
  vertices: region.length,
  preparedVertices: prepared.length,
  area: polygonArea(region),
  minDim: polygonMinDimension(region),
  concave: hasConcaveVertices(region),
  scanIntervals: maxScanlineIntervalCount(region, params.rowStep),
});

const { ringGroups, ringCount } = generateConcentricFill(prepared, {
  pitch: params.rowStep,
  margin: 0,
  spotRadius: params.spotRadius,
  clipParent: region,
});

console.log({ ringCount, ringGroups: ringGroups.length });

for (let gi = 0; gi < ringGroups.length; gi += 1) {
  for (const chain of ringGroups[gi]) {
    for (let i = 1; i < chain.points.length; i += 1) {
      const mid = [(chain.points[i - 1][0] + chain.points[i][0]) / 2, (chain.points[i - 1][1] + chain.points[i][1]) / 2];
      if (!pointInsidePolygon(mid as [number, number], region)) {
        console.log("ring", gi, "seg", i, chain.points[i - 1], "->", chain.points[i]);
      }
    }
  }
}

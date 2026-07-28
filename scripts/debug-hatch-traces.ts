import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { buildExposureFill } from "../src/lib/cam/exposureFill.ts";
import { extractExposureElements } from "../src/lib/cam/exposureElements.ts";
import { boundingBox, extractLayerPolygonsFromPlot } from "../src/lib/cam/extractGeometry.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";
import { countEngraveLines } from "../src/lib/cam/serpentine.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples/clockblock");
const filePaths = fs
  .readdirSync(samplesDir)
  .filter((name) => !name.startsWith("."))
  .map((name) => path.join(samplesDir, name));

const readResult = await read(filePaths);
const plotResult = plot(readResult);
const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.45), "in");
const params = buildExposureCamParams(pitch, mmToSourceUnits(0.1, "in"));

const layer = readResult.layers.find((item) => item.type === "copper" && item.side === "top")!;
const tree = plotResult.plotTreesById[layer.id];
const parseTree = readResult.parseTreesById[layer.id];

const raw = extractLayerPolygonsFromPlot(tree);
const elements = extractExposureElements(tree, pitch);
const traces = elements.filter((element) => element.kind === "trace");

const areas = raw
  .map((polygon) => {
    const bb = boundingBox([polygon]);
    return (bb.maxX - bb.minX) * (bb.maxY - bb.minY);
  })
  .sort((a, b) => a - b);

const offset = buildExposureFill(tree, params, {
  algorithm: "offset",
  fillEngine: "legacy",
  parseTree,
});
const offsetV2 = buildExposureFill(tree, params, {
  algorithm: "offset",
  fillEngine: "v2",
  parseTree,
});
const hatch = buildExposureFill(tree, params, {
  algorithm: "hatch",
  parseTree,
});

console.log({
  rawPolygons: raw.length,
  traceElements: traces.length,
  minPolyArea: areas[0]?.toExponential(3),
  medianPolyArea: areas[Math.floor(areas.length / 2)]?.toExponential(3),
  maxPolyArea: areas[areas.length - 1]?.toFixed(3),
  offsetLegacy: {
    traceRegions: offset.traceRegions,
    pours: offset.serpentineRegions,
    engrave: countEngraveLines(offset.chains),
  },
  offsetV2: {
    traceRegions: offsetV2.traceRegions,
    pours: offsetV2.serpentineRegions,
    engrave: countEngraveLines(offsetV2.chains),
  },
  hatch: {
    serpentine: hatch.serpentineRegions,
    regionCount: hatch.regionCount,
    engrave: countEngraveLines(hatch.chains),
  },
});

const thin = raw.filter((polygon) => {
  const bb = boundingBox([polygon]);
  return Math.min(bb.maxX - bb.minX, bb.maxY - bb.minY) < pitch * 2;
});
console.log("thin polygons (< 2*pitch):", thin.length);

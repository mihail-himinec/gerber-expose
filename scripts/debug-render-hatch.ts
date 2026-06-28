import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot, renderLayers } from "@tracespace/core";
import type { Element } from "hast";

import { extractFillRegionsFromRender } from "../src/lib/cam/extractRenderGeometry.ts";
import { boundingBox, polygonMinDimension } from "../src/lib/cam/extractGeometry.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { generateHatch } from "../src/lib/cam/hatch.ts";
import { decomposeRegionAtNecks } from "../src/lib/cam/regionDecompose.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const files = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(files);
const plotResult = plot(readResult);
const renderResult = renderLayers(plotResult);
const gto = readResult.layers.find((layer) => layer.filename.includes("TopSilk"))!;
const render = renderResult.rendersById[gto.id] as Element;
const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.45), "in");
const params = buildExposureCamParams(pitch, mmToSourceUnits(0.1, "in"));
const regions = extractFillRegionsFromRender(render);

let withHatch = 0;
let empty = 0;
let small = 0;
let sampleEmpty = null as null | { minDim: number; bb: ReturnType<typeof boundingBox> };

for (const region of regions) {
  const contour = region.contours[0];
  if (!contour) {
    continue;
  }
  const minDim = polygonMinDimension(contour);
  if (minDim < params.rowStep * 0.5) {
    small += 1;
    continue;
  }
  const parts = decomposeRegionAtNecks(contour, params.rowStep);
  const segments = generateHatch(parts.length > 0 ? parts : [contour], boundingBox([contour]), {
    linePitch: params.rowStep,
    margin: 0,
  });
  if (segments.length > 0) {
    withHatch += 1;
  } else {
    empty += 1;
    if (!sampleEmpty) {
      sampleEmpty = { minDim, bb: boundingBox([contour]) };
    }
  }
}

console.log({
  total: regions.length,
  withHatch,
  empty,
  small,
  pitch: params.rowStep,
  sampleEmpty,
});

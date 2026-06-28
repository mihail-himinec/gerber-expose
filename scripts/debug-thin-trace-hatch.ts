import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";
import { IMAGE_PATH } from "@tracespace/plotter";

import { buildHatchExposureFill } from "../src/lib/cam/exposureFillHatch.ts";
import { bufferStrokePolyline } from "../src/lib/cam/clipperGeom.ts";
import {
  boundingBox,
  pathSubchainsFromSegments,
  polygonMinDimension,
} from "../src/lib/cam/extractGeometry.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { generateHatch } from "../src/lib/cam/hatch.ts";
import { countEngraveLines, serpentineOrder } from "../src/lib/cam/serpentine.ts";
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

for (const graphic of tree.children) {
  if (graphic.type !== IMAGE_PATH || graphic.width !== 0.02) continue;
  const subchains = pathSubchainsFromSegments(graphic.segments).filter((c) => c.length >= 2);
  if (subchains.length !== 1 || subchains[0].length !== 2) continue;

  const half = graphic.width / 2;
    const polys = bufferStrokePolyline(subchains[0], half, false);
  for (const poly of polys) {
    const bb = boundingBox([poly]);
    const segs = generateHatch([poly], bb, { linePitch: params.rowStep, margin: 0 });
    const ordered = serpentineOrder(segs, params.rowStep);
    console.log({
      width: graphic.width,
      polyPoints: poly.length,
      minDim: polygonMinDimension(poly),
      bb: {
        w: (bb.maxX - bb.minX).toFixed(4),
        h: (bb.maxY - bb.minY).toFixed(4),
      },
      hatchSegs: segs.length,
      engraveLines: ordered.length,
    });
  }
}

const fill = buildHatchExposureFill(tree, params, 0);
console.log("total engrave:", countEngraveLines(fill.chains));

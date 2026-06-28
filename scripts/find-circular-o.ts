import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";
import { IMAGE_PATH } from "@tracespace/plotter";

import { bufferStrokePolyline, polygonArea } from "../src/lib/cam/clipperGeom.ts";
import {
  pathIsClosed,
  pathSubchainsFromSegments,
  boundingBox,
  polygonAspectRatio,
} from "../src/lib/cam/extractGeometry.ts";
import { scanLineIntervals } from "../src/lib/cam/hatch.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const readResult = await read(fs.readdirSync(samplesDir).map((n) => path.join(samplesDir, n)));
const plotResult = plot(readResult);
const gto = readResult.layers.find((l) => l.filename.includes("TopSilk"))!;
const tree = plotResult.plotTreesById[gto.id];

console.log("Single closed circular-ish subchains (letter O candidates):\n");

for (let idx = 0; idx < tree.children.length; idx += 1) {
  const graphic = tree.children[idx];
  if (graphic.type !== IMAGE_PATH) continue;

  const subs = pathSubchainsFromSegments(graphic.segments);
  if (subs.length !== 1) continue;

  const points = subs[0];
  if (!pathIsClosed(points, graphic.width)) continue;
  if (points.length < 8) continue;

  const polys = bufferStrokePolyline(points, graphic.width / 2, true);
  if (polys.length !== 1) continue;

  const poly = polys[0];
  const bb = boundingBox([poly]);
  const w = bb.maxX - bb.minX;
  const h = bb.maxY - bb.minY;
  const aspect = polygonAspectRatio(poly);
  if (w < 0.03 || w > 0.2 || aspect > 1.5) continue;

  const cx = (bb.minX + bb.maxX) / 2;
  const cy = (bb.minY + bb.maxY) / 2;
  const intervals = scanLineIntervals([poly], cy);
  const centerInside = intervals.some(([x1, x2]) => cx >= x1 && cx <= x2);

  console.log({
    idx,
    pts: points.length,
    bb: `${w.toFixed(3)}x${h.toFixed(3)}`,
    aspect: aspect.toFixed(2),
    area: polygonArea(poly).toFixed(5),
    centerInside,
    pos: `(${cx.toFixed(2)},${cy.toFixed(2)})`,
  });
}

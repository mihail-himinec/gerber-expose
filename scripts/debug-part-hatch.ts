/**
 * Probe hatch generation for the pour part containing a point.
 * Usage: npx tsx scripts/debug-part-hatch.ts <sample> <px> <py>
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { buildLayerModel, flattenLayerModel } from "../src/lib/layer/index.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";
import { decomposeRegionAtNecks } from "../src/lib/cam/regionDecompose.ts";
import { generateHatch } from "../src/lib/cam/hatch.ts";
import { boundingBox, type Point } from "../src/lib/cam/extractGeometry.ts";
import { polygonArea } from "../src/lib/cam/clipperGeom.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const [sampleName, pxS, pyS] = process.argv.slice(2);
const [px, py] = [pxS, pyS].map(Number);
const samplePath = path.join(__dirname, "../samples", sampleName);

const files = fs
  .readdirSync(samplePath)
  .filter((name) => {
    if (name.startsWith(".")) return false;
    const lower = name.toLowerCase();
    if (lower.startsWith("how-to") || lower.startsWith("readme")) return false;
    return /\.(g[a-z0-9]+|drl|xln|txt)$/i.test(name);
  })
  .map((name) => path.join(samplePath, name));

const readResult = await read(files);
const plotResult = plot(readResult);
const copper = readResult.layers.find((l) => l.type === "copper" && l.side === "top")!;
const parseTree = readResult.parseTreesById[copper.id];
const plotTree = plotResult.plotTreesById[copper.id];

const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.3), "mm");
const params = buildExposureCamParams(pitch, mmToSourceUnits(0.1, "mm"));
const model = buildLayerModel(copper.id, parseTree, plotTree, pitch);
const flattened = flattenLayerModel(model, pitch);

const pourEl = model.elements
  .filter((e) => e.kind === "pour")
  .map((e) => ({ contours: (e as { contours: Point[][] }).contours }))
  .sort(
    (a, b) =>
      polygonArea(boundingBoxArea(b.contours)) - polygonArea(boundingBoxArea(a.contours)),
  )[0];
function boundingBoxArea(contours: Point[][]): Point[] {
  const bb = boundingBox(contours);
  return [
    [bb.minX, bb.minY],
    [bb.maxX, bb.minY],
    [bb.maxX, bb.maxY],
    [bb.minX, bb.maxY],
  ];
}
console.log(`element pour contours=${pourEl.contours.length} pts=${pourEl.contours[0].length}`);

import { unionPolygons } from "../src/lib/cam/clipperGeom.ts";
const resolved = unionPolygons([pourEl.contours[0]]);
console.log(`resolved into ${resolved.length} clean polygons`);
resolved.forEach((poly, i) => {
  const bb = boundingBox([poly]);
  console.log(
    `  resolved ${i}: pts=${poly.length} area=${polygonArea(poly).toFixed(3)} bbox=(${bb.minX.toFixed(2)},${bb.minY.toFixed(2)})-(${bb.maxX.toFixed(2)},${bb.maxY.toFixed(2)})`,
  );
});

function pointInPoly(x: number, y: number, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y) {
      const xc = xi + ((y - yi) / (yj - yi)) * (xj - xi);
      if (xc > x) inside = !inside;
    }
  }
  return inside;
}

const source = resolved.find((poly) => pointInPoly(px, py, poly)) ?? resolved[0];
const parts = decomposeRegionAtNecks(source, params.rowStep);
console.log(`decomposed into ${parts.length} parts`);
parts.forEach((part, i) => {
  const bb = boundingBox([part]);
  console.log(
    `  part ${i}: pts=${part.length} area=${polygonArea(part).toFixed(3)} bbox=(${bb.minX.toFixed(2)},${bb.minY.toFixed(2)})-(${bb.maxX.toFixed(2)},${bb.maxY.toFixed(2)})`,
  );
});

const idx = parts.findIndex((part) => pointInPoly(px, py, part));
console.log(`point (${px},${py}) is in part ${idx}`);
if (idx < 0) process.exit(0);

const part = parts[idx];
const bb = boundingBox([part]);
const segments = generateHatch([part], bb, { linePitch: params.rowStep, margin: 0 });
console.log(`hatch segments (margin=0): ${segments.length}`);
const segmentsM = generateHatch([part], bb, { linePitch: params.rowStep, margin: params.spotRadius });
console.log(`hatch segments (margin=spotRadius): ${segmentsM.length}`);

// SVG: part outline + hatch lines
const w = bb.maxX - bb.minX;
const h = bb.maxY - bb.minY;
const pad = w * 0.05;
const sx = (x: number) => (((x - bb.minX + pad) / (w + 2 * pad)) * 1000).toFixed(2);
const sy = (y: number) => ((1 - (y - bb.minY + pad) / (h + 2 * pad)) * 1000).toFixed(2);
const outline = `<polygon points="${part.map(([x, y]) => `${sx(x)},${sy(y)}`).join(" ")}" fill="none" stroke="#0a0" stroke-width="1"/>`;
const lines = segments
  .map(
    (s) =>
      `<line x1="${sx(s.x1)}" y1="${sy(s.y1)}" x2="${sx(s.x2)}" y2="${sy(s.y2)}" stroke="#c8a000" stroke-width="1.5"/>`,
  )
  .join("\n");
const out = path.join(__dirname, `part-hatch-${sampleName}.svg`);
fs.writeFileSync(
  out,
  `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><rect width="1000" height="1000" fill="white"/>\n${outline}\n${lines}\n</svg>`,
);
console.log(`wrote ${out}`);

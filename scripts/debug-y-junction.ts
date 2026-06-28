import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { buildExposureFill } from "../src/lib/cam/exposureFill.ts";
import { extractExposureElements } from "../src/lib/cam/exposureElements.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { pointInsidePolygon } from "../src/lib/cam/polygonTopology.ts";
import { bufferOpenPolyline } from "../src/lib/cam/clipperGeom.ts";
import { padShapeToPolygon } from "../src/lib/cam/exposureElements.ts";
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
const fill = buildExposureFill(tree, params);
const elements = extractExposureElements(tree, pitch);

// Y-junction area roughly x=2.7-3.2 y=2.6-3.0 plot coords
const x0 = 2.6;
const x1 = 3.3;
const y0 = 2.5;
const y1 = 3.1;

function inBox(x: number, y: number) {
  return x >= x0 && x <= x1 && y >= y0 && y <= y1;
}

const display = fill.chains;
let inBoxSegs = 0;
let longInBox = 0;
for (const chain of display) {
  for (let i = 1; i < chain.points.length; i++) {
    const [x1p, y1p] = chain.points[i - 1];
    const [x2p, y2p] = chain.points[i];
    const mx = (x1p + x2p) / 2;
    const my = (y1p + y2p) / 2;
    if (inBox(mx, my)) {
      inBoxSegs += 1;
      const len = Math.hypot(x2p - x1p, y2p - y1p);
      if (len > 0.08) longInBox += 1;
      if (inBoxSegs <= 8) {
        console.log("seg", [x1p, y1p], "->", [x2p, y2p], "len", len.toFixed(4));
      }
    }
  }
}

console.log({ inBoxSegs, longInBox, travel: fill.travelSegments.length });

// Check segments in void: point inside ANY copper element?
const copperPolys: Array<{ id: number; poly: [number, number][] }> = [];
elements.forEach((el, id) => {
  if (el.kind === "trace") {
    const loop = el.closed ? [...el.centerline, el.centerline[0]] : el.centerline;
    const buf = bufferOpenPolyline(loop, el.width / 2)[0];
    if (buf) copperPolys.push({ id, poly: buf });
  } else if (el.kind === "pad") {
    copperPolys.push({ id, poly: padShapeToPolygon(el.shape) });
  } else {
    copperPolys.push({ id, poly: el.kind === "pour" ? el.contours[0] : null });
  }
});

function inAnyCopper(x: number, y: number) {
  for (const { poly } of copperPolys) {
    if (pointInsidePolygon([x, y], poly)) return true;
  }
  return false;
}

let outsideCopper = 0;
for (const chain of display) {
  for (let i = 1; i < chain.points.length; i++) {
    const a = chain.points[i - 1];
    const b = chain.points[i];
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    if (!inAnyCopper(mx, my)) {
      outsideCopper += 1;
      if (outsideCopper <= 6) {
        console.log("outside copper", a, b);
      }
    }
  }
}
console.log({ outsideCopper, totalSegs: fill.chains.reduce((s, c) => s + Math.max(0, c.points.length - 1), 0) });

// travel in box
let travelInBox = 0;
for (const t of fill.travelSegments) {
  const mx = (t.x1 + t.x2) / 2;
  const my = (-t.y1 - t.y2) / 2; // travel is plot, display flip
  if (inBox(t.x1, -t.y1) || inBox(t.x2, -t.y2)) travelInBox += 1;
}
console.log({ travelInBox });

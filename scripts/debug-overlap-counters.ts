import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot, renderLayers } from "@tracespace/core";
import type { Element } from "hast";

import { extractFillRegionsFromRender } from "../src/lib/cam/extractRenderGeometry.ts";
import { scanLineIntervals } from "../src/lib/cam/hatch.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const files = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(files);
const plotResult = plot(readResult);
const renderResult = renderLayers(plotResult);
const gto = readResult.layers.find((l) => l.filename.includes("TopSilk"))!;
const render = renderResult.rendersById[gto.id] as Element;

function pointInPolygon(point: [number, number], polygon: [number, number][]): boolean {
  const [x, y] = point;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function pointInsideRegion(point: [number, number], contours: [number, number][][], evenOdd: boolean): boolean {
  if (!evenOdd) {
    return contours.some((c) => pointInPolygon(point, c));
  }
  let crossings = 0;
  for (const poly of contours) {
    const [x, y] = point;
    for (let i = 0; i < poly.length; i += 1) {
      const [x1, y1] = poly[i];
      const [x2, y2] = poly[(i + 1) % poly.length];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        const t = (y - y1) / (y2 - y1);
        if (x1 + t * (x2 - x1) > x) crossings += 1;
      }
    }
  }
  return crossings % 2 === 1;
}

const regions = extractFillRegionsFromRender(render);

// Scan for points that are inside many regions (overlap = solid look)
// Text block roughly x 0.3-3.5, y 0.3-3.8 in plot coords
let maxCover = 0;
let maxPoint: [number, number] = [0, 0];
let maxRegions: typeof regions = [];

for (let gx = 0.5; gx <= 3.0; gx += 0.02) {
  for (let gy = 0.5; gy <= 3.5; gy += 0.02) {
    const covering = regions.filter((r) => pointInsideRegion([gx, gy], r.contours, r.evenOdd));
    if (covering.length > maxCover) {
      maxCover = covering.length;
      maxPoint = [gx, gy];
      maxRegions = covering;
    }
  }
}

console.log("max overlap", maxCover, "at", maxPoint);
console.log(
  "covering types",
  maxRegions.map((r) => ({ evenOdd: r.evenOdd, n: r.contours.length })),
);

// Find overlap points with >= 3 regions (likely junction/counter fill)
let hotSpots = 0;
for (let gx = 0.3; gx <= 3.5; gx += 0.05) {
  for (let gy = 0.3; gy <= 3.8; gy += 0.05) {
    const n = regions.filter((r) => pointInsideRegion([gx, gy], r.contours, r.evenOdd)).length;
    if (n >= 4) hotSpots += 1;
  }
}
console.log("grid points with >=4 overlapping regions", hotSpots);

// Test specific: point in top of 'e' bowl - scan along x for y~1.0-1.5 where overlap high
for (const gy of [1.0, 1.2, 1.4, 1.6, 2.0, 2.5, 3.0]) {
  for (const gx of [0.8, 1.0, 1.2, 1.4, 1.6, 2.0, 2.5]) {
    const covering = regions.filter((r) => pointInsideRegion([gx, gy], r.contours, r.evenOdd));
    if (covering.length >= 3) {
      console.log(`overlap ${covering.length} at (${gx}, ${gy})`, covering.map((r) => r.evenOdd));
    }
  }
}

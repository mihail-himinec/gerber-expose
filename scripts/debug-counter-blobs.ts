import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot, renderLayers } from "@tracespace/core";
import type { Element } from "hast";

import { polygonArea } from "../src/lib/cam/clipperGeom.ts";
import { extractFillRegionsFromRender } from "../src/lib/cam/extractRenderGeometry.ts";
import { boundingBox } from "../src/lib/cam/extractGeometry.ts";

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
  const [x, y] = point;
  for (const poly of contours) {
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

// Find points covered by exactly one non-evenOdd region (solid footprint)
const samples: Array<{ p: [number, number]; area: number; bb: ReturnType<typeof boundingBox> }> = [];

for (let gx = 0.4; gx <= 3.2; gx += 0.01) {
  for (let gy = 0.8; gy <= 3.6; gy += 0.01) {
    const covering = regions.filter((r) => pointInsideRegion([gx, gy], r.contours, r.evenOdd));
    if (covering.length !== 1) continue;
    const r = covering[0];
    if (r.evenOdd || r.contours.length !== 1) continue;
    const area = polygonArea(r.contours[0]);
    const bb = boundingBox([r.contours[0]]);
    const w = bb.maxX - bb.minX;
    const h = bb.maxY - bb.minY;
    // Counter-like: roughly square-ish blob, not thin line (aspect ratio < 4)
    const aspect = Math.max(w, h) / Math.max(Math.min(w, h), 1e-9);
    if (w > 0.015 && h > 0.015 && aspect < 3 && area > 0.0002) {
      samples.push({ p: [gx, gy], area, bb });
    }
  }
}

console.log("blob-like single-region points", samples.length);
samples.sort((a, b) => b.area - a.area);
console.log("top 5", samples.slice(0, 5));

// For top blob point, describe the region
if (samples[0]) {
  const p = samples[0].p;
  const r = regions.find((reg) => pointInsideRegion(p, reg.contours, reg.evenOdd));
  if (r) {
    const bb = boundingBox(r.contours);
    console.log("region at max blob", {
      evenOdd: r.evenOdd,
      area: polygonArea(r.contours[0]),
      bb,
      pts: r.contours[0].length,
    });
  }
}

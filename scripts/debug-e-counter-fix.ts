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
const render = renderLayers(plot(readResult)).rendersById[
  readResult.layers.find((l) => l.filename.includes("TopSilk"))!.id
] as Element;

function pointInPolygon(point: [number, number], polygon: [number, number][]): boolean {
  const [x, y] = point;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function pointInsideRegion(point: [number, number], contours: [number, number][][], evenOdd: boolean): boolean {
  if (!evenOdd) return contours.some((c) => pointInPolygon(point, c));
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

// Counter center of 'e' in "made" (blob was at ~3.045, 3.31)
const testPoints: [number, number][] = [
  [3.045, 3.31],
  [3.04, 3.325],
  [3.05, 3.3],
  [3.035, 3.315],
];

for (const counterCenter of testPoints) {
  const covering = regions.filter((r) => pointInsideRegion(counterCenter, r.contours, r.evenOdd));
  console.log("point", counterCenter, "covering", covering.length);
}

// Old blob bbox should not be filled by single large region
const blobPoint: [number, number] = [3.045, 3.31];
const bigCovers = regions.filter((r) => {
  if (r.evenOdd || r.contours.length !== 1) return false;
  if (!pointInPolygon(blobPoint, r.contours[0])) return false;
  const area = polygonArea(r.contours[0]);
  return area > 0.0005;
});
console.log("large single regions covering counter", bigCovers.length);

console.log("total regions", regions.length);

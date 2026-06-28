import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot, renderLayers } from "@tracespace/core";
import type { Element } from "hast";

import {
  extractCopperPolygonsFromRender,
  svgPolygonsToPlot,
} from "../src/lib/cam/extractRenderGeometry.ts";
import { unionPolygons } from "../src/lib/cam/clipperGeom.ts";
import { generateHatch } from "../src/lib/cam/hatch.ts";
import { boundingBox } from "../src/lib/cam/extractGeometry.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const filePaths = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(filePaths);
const plotResult = plot(readResult);
const renderLayersResult = renderLayers(plotResult);

const topCopper = readResult.layers.find((l) => l.type === "copper" && l.side === "top")!;
const render = renderLayersResult.rendersById[topCopper.id] as Element;

const svgPolys = extractCopperPolygonsFromRender(render);
const merged = unionPolygons(svgPolygonsToPlot(svgPolys));

console.log({
  rawPolygons: svgPolys.length,
  mergedPolygons: merged.length,
  rawBbox: boundingBox(svgPolys),
  mergedBbox: boundingBox(merged),
});

// Find hatch segments that span large gaps - wide intervals at a scanline
const plotPolys = svgPolygonsToPlot(svgPolys);
const bbox = boundingBox(plotPolys);
const segments = generateHatch(plotPolys, bbox, { linePitch: 0.08 / 25.4, margin: 0 });

// Segments that might bridge: very wide compared to typical trace (~0.05in)
const wide = segments
  .map((s) => ({ ...s, width: Math.abs(s.x2 - s.x1) }))
  .filter((s) => s.width > 0.15)
  .slice(0, 10);

console.log("Wide hatch segments (>0.15in):", wide.length, wide.slice(0, 5));

const perPoly = generateHatch(plotPolys, bbox, { linePitch: 0.08 / 25.4, margin: 0 });
const mergedPolys = unionPolygons(plotPolys.filter((poly) => poly.length >= 3));
const withUnion = generateHatch(mergedPolys, bbox, { linePitch: 0.08 / 25.4, margin: 0 });
console.log("segments per polygon:", perPoly.length, "after manual union:", withUnion.length);

// Huge polygons in svg space
const huge = svgPolys.filter((poly) => {
  const bb = boundingBox([poly]);
  return bb.maxX - bb.minX > 0.5 || bb.maxY - bb.minY > 0.5;
});
console.log("Huge raw polygons (>0.5in):", huge.length);
for (const [i, poly] of huge.entries()) {
  console.log(`  huge[${i}] bbox:`, boundingBox([poly]), "points:", poly.length);
}

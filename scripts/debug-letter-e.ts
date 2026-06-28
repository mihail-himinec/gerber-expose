import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot, renderLayers } from "@tracespace/core";
import type { Element } from "hast";

import { extractFillRegionsFromRender } from "../src/lib/cam/extractRenderGeometry.ts";
import { boundingBox, polygonMinDimension } from "../src/lib/cam/extractGeometry.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { generateHatch } from "../src/lib/cam/hatch.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const files = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(files);
const plotResult = plot(readResult);
const renderResult = renderLayers(plotResult);
const gto = readResult.layers.find((l) => l.filename.includes("TopSilk"))!;
const render = renderResult.rendersById[gto.id] as Element;
const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.45), "in");
const params = buildExposureCamParams(pitch, mmToSourceUnits(0.1, "in"));

function walk(node: Element, visit: (el: Element) => void): void {
  if (node.tagName === "svg") {
    for (const child of node.children ?? []) {
      if (typeof child !== "string") walk(child, visit);
    }
    return;
  }
  visit(node);
  for (const child of node.children ?? []) {
    if (typeof child !== "string") walk(child, visit);
  }
}

// Find path graphics that might be letter "e" region - bbox around text area
// Gyver Control is roughly center of sample board
const regions = extractFillRegionsFromRender(render);

// Group regions by bbox center, find ones with evenOdd that might be e-like (ring + hole)
let evenOddSmall = 0;
let evenOddZeroSeg = 0;
let overlapCandidates: Array<{ bb: ReturnType<typeof boundingBox>; segs: number; evenOdd: boolean; n: number }> = [];

for (const region of regions) {
  const bb = boundingBox(region.contours);
  const w = bb.maxX - bb.minX;
  const h = bb.maxY - bb.minY;
  const segs = generateHatch(region.contours, bb, {
    linePitch: params.rowStep,
    margin: 0,
    evenOddCompound: region.evenOdd,
  }).length;

  if (region.evenOdd) evenOddSmall += 1;
  if (region.evenOdd && segs === 0) evenOddZeroSeg += 1;

  // Letter stroke width ~0.01-0.02, letter height ~0.1-0.3 in inch coords
  if (w < 0.15 && h < 0.15 && w > 0.02) {
    overlapCandidates.push({ bb, segs, evenOdd: region.evenOdd, n: region.contours.length });
  }
}

console.log({
  totalRegions: regions.length,
  evenOdd: evenOddSmall,
  evenOddZeroSeg,
  letterSized: overlapCandidates.length,
});

// Inspect paths with many subpaths (letter e might be outer+inner in one path)
walk(render, (el) => {
  if (el.tagName !== "path") return;
  const d = String(el.properties?.d ?? "");
  const mCount = (d.match(/M/g) ?? []).length;
  if (mCount < 2) return;
  const sw = Number(el.properties?.strokeWidth ?? 0);
  const fill = String(el.properties?.fill ?? "");
  const isStroke = sw > 0 && (fill === "none" || fill === "transparent");

  const mini: Element = { type: "element", tagName: "svg", properties: {}, children: [el] };
  const rs = extractFillRegionsFromRender(mini);
  const multiEvenOdd = rs.filter((r) => r.evenOdd);
  if (rs.length >= 2 || multiEvenOdd.length > 0) {
    console.log("multi-subpath path", {
      isStroke,
      mCount,
      regions: rs.length,
      evenOddRegions: multiEvenOdd.length,
      dPreview: d.slice(0, 100),
    });
  }
});

// Simulate letter "e": closed outer stroke + inner hole as separate stroke arcs?
// Check regions that overlap same bbox (double hatch = solid look)

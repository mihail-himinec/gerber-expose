import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot, renderLayers } from "@tracespace/core";
import type { Element } from "hast";

import { extractFillRegionsFromRender } from "../src/lib/cam/extractRenderGeometry.ts";
import { buildHatchExposureFill } from "../src/lib/cam/exposureFillHatch.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { polygonMinDimension } from "../src/lib/cam/extractGeometry.ts";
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
const tree = plotResult.plotTreesById[gto.id];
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

walk(render, (el) => {
  if (el.tagName !== "path") return;
  const d = String(el.properties?.d ?? "");
  if (!d.includes("A")) return;
  const sw = Number(el.properties?.strokeWidth ?? 0);
  const fill = String(el.properties?.fill ?? "");
  const isStroke = sw > 0 && (fill === "none" || fill === "transparent");
  console.log("path", { isStroke, sw, dLen: d.length, d: d.slice(0, 120) });

  // Extract regions only from this path by wrapping in svg
  const miniRender: Element = {
    type: "element",
    tagName: "svg",
    properties: {},
    children: [el],
  };
  const regions = extractFillRegionsFromRender(miniRender);
  console.log("regions", regions.length, regions.map((r) => ({
    evenOdd: r.evenOdd,
    n: r.contours.length,
    minDim: polygonMinDimension(r.contours[0]),
  })));

  for (const region of regions) {
    const segs = generateHatch(region.contours, { minX: 0, minY: 0, maxX: 1, maxY: 1 }, {
      linePitch: params.rowStep,
      margin: 0,
      evenOddCompound: region.evenOdd,
    });
    console.log("  hatch segs", segs.length, "evenOdd", region.evenOdd);
  }
});

const fill = buildHatchExposureFill(render, tree, params, 0);
console.log("total chains", fill.chains.length);

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot, renderLayers } from "@tracespace/core";
import type { Element } from "hast";

import { offsetPolygons, polygonArea } from "../src/lib/cam/clipperGeom.ts";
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

function parsePathSubpathsSimple(d: string): [number, number][][] {
  const tokens = d.match(/[MLAZ]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g) ?? [];
  const subpaths: [number, number][][] = [];
  let current: [number, number][] = [];
  let i = 0;
  const flush = (closed: boolean) => {
    if (current.length >= 2) {
      if (closed && current.length >= 3) {
        const f = current[0];
        const l = current[current.length - 1];
        if (Math.hypot(f[0] - l[0], f[1] - l[1]) > 0.0005) current = [...current, f];
      }
      subpaths.push(current);
    }
    current = [];
  };
  while (i < tokens.length) {
    const t = tokens[i];
    if (t === "M") {
      flush(false);
      current.push([Number(tokens[i + 1]), Number(tokens[i + 2])]);
      i += 3;
    } else if (t === "L") {
      current.push([Number(tokens[i + 1]), Number(tokens[i + 2])]);
      i += 3;
    } else if (t === "A") {
      current.push([Number(tokens[i + 6]), Number(tokens[i + 7])]);
      i += 8;
    } else if (t === "Z") {
      flush(true);
      i += 1;
    } else i += 1;
  }
  flush(false);
  return subpaths;
}

let solidFallback = 0;
let solidSamples: string[] = [];

walk(render, (el) => {
  if (el.tagName !== "path") return;
  const d = String(el.properties?.d ?? "");
  const sw = Number(el.properties?.strokeWidth ?? 0);
  const fill = String(el.properties?.fill ?? "");
  if (!(sw > 0 && (fill === "none" || fill === "transparent"))) return;

  const half = sw / 2;
  for (const sub of parsePathSubpathsSimple(d)) {
    if (sub.length < 3) continue;
    const f = sub[0];
    const l = sub[sub.length - 1];
    if (Math.hypot(f[0] - l[0], f[1] - l[1]) > 0.0005) continue;

    const outer = offsetPolygons([sub], half);
    const inner = offsetPolygons([sub], -half);
    if (outer.length > 0 && inner.length === 0) {
      solidFallback += 1;
      if (solidSamples.length < 5) {
        const bb = boundingBox(outer);
        solidSamples.push(
          `w=${(bb.maxX - bb.minX).toFixed(4)} h=${(bb.maxY - bb.minY).toFixed(4)} area=${polygonArea(outer[0]).toFixed(6)} sw=${sw}`,
        );
      }
    }
  }
});

console.log({ solidFallback, solidSamples });

// Regions that are single contour evenOdd false with large area (solid fills)
const regions = extractFillRegionsFromRender(render);
let bigSolid = 0;
for (const r of regions) {
  if (r.evenOdd || r.contours.length !== 1) continue;
  const area = polygonArea(r.contours[0]);
  const bb = boundingBox([r.contours[0]]);
  const w = bb.maxX - bb.minX;
  const h = bb.maxY - bb.minY;
  if (area > 0.0005 && w > 0.02 && h > 0.02) {
    bigSolid += 1;
  }
}
console.log({ bigSolidSingleContour: bigSolid });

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

const targetBb = { minX: 3.0162, minY: 3.2693, maxX: 3.0771, maxY: 3.3557 };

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

function bbMatch(a: ReturnType<typeof boundingBox>, b: typeof targetBb, tol = 0.002): boolean {
  return (
    Math.abs(a.minX - b.minX) < tol &&
    Math.abs(a.minY - b.minY) < tol &&
    Math.abs(a.maxX - b.maxX) < tol &&
    Math.abs(a.maxY - b.maxY) < tol
  );
}

walk(render, (el) => {
  if (el.tagName !== "path") return;
  const mini: Element = { type: "element", tagName: "svg", properties: {}, children: [el] };
  const rs = extractFillRegionsFromRender(mini);
  for (const r of rs) {
    for (const c of r.contours) {
      const bb = boundingBox([c]);
      if (bbMatch(bb, targetBb)) {
        console.log("FOUND path", {
          evenOdd: r.evenOdd,
          area: polygonArea(c).toFixed(6),
          d: String(el.properties?.d ?? "").slice(0, 200),
          sw: el.properties?.strokeWidth,
        });
      }
    }
  }
});

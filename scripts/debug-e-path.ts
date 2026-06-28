import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot, renderLayers } from "@tracespace/core";
import type { Element } from "hast";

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

const targetBb = { minX: 3.0162, minY: 3.2693, maxX: 3.0771, maxY: 3.3557 };

walk(render, (el) => {
  if (el.tagName !== "path") return;
  const d = String(el.properties?.d ?? "");
  if (!d.startsWith("M2.95 -3.3507")) return;

  console.log("full d length", d.length);
  const mini: Element = { type: "element", tagName: "svg", properties: {}, children: [el] };
  const rs = extractFillRegionsFromRender(mini);
  console.log("regions", rs.length);

  rs.forEach((r, i) => {
    const bb = boundingBox(r.contours);
    const w = bb.maxX - bb.minX;
    const h = bb.maxY - bb.minY;
    const match =
      Math.abs(bb.minX - targetBb.minX) < 0.003 && Math.abs(bb.minY - targetBb.minY) < 0.003;
    if (match || w > 0.04) {
      console.log(i, {
        evenOdd: r.evenOdd,
        n: r.contours.length,
        bb,
        w: w.toFixed(4),
        h: h.toFixed(4),
        match,
      });
    }
  });
});

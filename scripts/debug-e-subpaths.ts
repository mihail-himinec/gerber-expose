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

walk(render, (el) => {
  if (el.tagName !== "path") return;
  const d = String(el.properties?.d ?? "");
  if (!d.startsWith("M2.95 -3.3507")) return;

  // Extract each region by wrapping synthetic single-subpath paths is hard;
  // instead list all regions with index and first/last points
  const mini: Element = { type: "element", tagName: "svg", properties: {}, children: [el] };
  const rs = extractFillRegionsFromRender(mini);

  rs.forEach((r, i) => {
    const c = r.contours[0];
    if (!c) return;
    console.log(`region ${i}`, {
      evenOdd: r.evenOdd,
      nContours: r.contours.length,
      bb: boundingBox(r.contours),
      first3: c.slice(0, 3),
      last3: c.slice(-3),
    });
  });

  console.log("\nraw d subpaths by M split:");
  const parts = d.split(/(?=M)/);
  parts.forEach((part, i) => {
    if (!part.trim()) return;
    console.log(`subpath ${i}`, part.slice(0, 120));
  });

  const sp4 = parts[4];
  if (sp4) {
    console.log("\nfull subpath 4:", sp4);
    // parse with extractRenderGeometry logic - check closed
    const tokens = sp4.match(/[MLAZ]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g) ?? [];
    const pts: [number, number][] = [];
    let i = 0;
    while (i < tokens.length) {
      if (tokens[i] === "M" || tokens[i] === "L") {
        pts.push([Number(tokens[i + 1]), Number(tokens[i + 2])]);
        i += 3;
      } else if (tokens[i] === "A") {
        pts.push([Number(tokens[i + 6]), Number(tokens[i + 7])]);
        i += 8;
      } else i += 1;
    }
    const f = pts[0];
    const l = pts[pts.length - 1];
    console.log("subpath4 points", pts.length, "first", f, "last", l, "dist", Math.hypot(f[0]-l[0], f[1]-l[1]));
  }
});

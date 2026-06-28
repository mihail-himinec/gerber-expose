import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot, renderLayers } from "@tracespace/core";
import type { Element } from "hast";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const files = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(files);
const plotResult = plot(readResult);
const renderResult = renderLayers(plotResult);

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

for (const layer of readResult.layers.filter((l) => l.type === "silkscreen")) {
  const render = renderResult.rendersById[layer.id] as Element;
  let circles = 0;
  let circleStroke = 0;
  let pathArcOnly = 0;

  walk(render, (el) => {
    if (el.tagName === "circle") {
      circles += 1;
      const sw = Number(el.properties?.strokeWidth ?? 0);
      const fill = String(el.properties?.fill ?? "");
      if (sw > 0 && (fill === "none" || fill === "transparent")) circleStroke += 1;
    }
    if (el.tagName === "path") {
      const d = String(el.properties?.d ?? "");
      if (d.includes("A") && !d.includes("L")) pathArcOnly += 1;
    }
  });

  console.log(layer.filename, { circles, circleStroke, pathArcOnly });
}

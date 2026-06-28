import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { read, plot, renderLayers } from "@tracespace/core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(__dirname, "../samples/clockblock");
const readResult = await read(fs.readdirSync(dir).map((f) => path.join(dir, f)));
const plotResult = plot(readResult);
const layer = readResult.layers.find((l) => l.filename.includes("F_SilkS"));
const tree = plotResult.plotTreesById[layer.id];

function walkTree(node, visit) {
  visit(node);
  for (const c of node.children ?? []) walkTree(c, visit);
}

let circles = 0;
walkTree(tree, (node) => {
  if (node.type !== "circle") return;
  circles += 1;
  if (circles <= 5) console.log("plot circle", { cx: node.cx, cy: node.cy, r: node.r, width: node.width, erase: node.erase });
});
console.log("total plot circles", circles);

// compare render circle r=0.0522125
const render = renderLayers(plotResult).rendersById[layer.id];
function walkRender(node, visit) {
  if (node.tagName === "svg") {
    for (const c of node.children ?? []) if (typeof c !== "string") walkRender(c, visit);
    return;
  }
  visit(node);
}
walkRender(render, (el) => {
  if (el.tagName === "circle" && Number(el.properties?.r) > 0.05) {
    console.log("render circle r=", el.properties?.r);
  }
});

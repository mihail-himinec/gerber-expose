/**
 * Dump fill chains of a given kind to SVG.
 * Usage: npx tsx scripts/debug-kind-dump.ts <sample> <kind> [engine] [--crop=x,y,w,h]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { buildCamPlan } from "../src/lib/cam/camPlan.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { buildLayerModel, flattenLayerModel } from "../src/lib/layer/index.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";
import { unionPolygons } from "../src/lib/cam/clipperGeom.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const [sampleName, kind, engine = "v2"] = args;
const cropArg = args.find((a) => a.startsWith("--crop="));
const crop = cropArg ? cropArg.slice(7).split(",").map(Number) : null;
const samplePath = path.join(__dirname, "../samples", sampleName);

const files = fs
  .readdirSync(samplePath)
  .filter((name) => {
    if (name.startsWith(".")) return false;
    const lower = name.toLowerCase();
    if (lower.startsWith("how-to") || lower.startsWith("readme")) return false;
    return /\.(g[a-z0-9]+|drl|xln|txt)$/i.test(name);
  })
  .map((name) => path.join(samplePath, name));

const readResult = await read(files);
const plotResult = plot(readResult);
const copper = readResult.layers.find((l) => l.type === "copper" && l.side === "top")!;
const parseTree = readResult.parseTreesById[copper.id];
const plotTree = plotResult.plotTreesById[copper.id];

const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.3), "mm");
const params = buildExposureCamParams(pitch, mmToSourceUnits(0.1, "mm"));
const model = buildLayerModel(copper.id, parseTree, plotTree, pitch);
const flattened = flattenLayerModel(model, pitch);

const plan = buildCamPlan(model, params, {
  algorithm: "offset",
  fillEngine: engine as "legacy" | "v2",
});

const kinds = new Map<string, number>();
for (const chain of plan.fill.chains) {
  const k = (chain as { kind?: string }).kind ?? "?";
  kinds.set(k, (kinds.get(k) ?? 0) + 1);
}
console.log("chain kinds:", Object.fromEntries(kinds));

const chains = plan.fill.chains.filter(
  (c) => ((c as { kind?: string }).kind ?? "?") === kind,
);
console.log(`kind=${kind}: ${chains.length} chains`);

const copperPolys = unionPolygons(flattened.islands.flatMap((i) => i.contours));

const b = crop
  ? { minX: crop[0], minY: crop[1], maxX: crop[0] + crop[2], maxY: crop[1] + crop[3] }
  : flattened.bounds;
const w = b.maxX - b.minX;
const h = b.maxY - b.minY;
const sx = (x: number) => (((x - b.minX) / w) * 1000).toFixed(2);
const sy = (y: number) => ((1 - (y - b.minY) / h) * 1000).toFixed(2);

const copperPaths = copperPolys
  .map(
    (poly) =>
      `<polygon points="${poly.map(([x, y]) => `${sx(x)},${sy(y)}`).join(" ")}" fill="none" stroke="#0a0" stroke-width="0.8"/>`,
  )
  .join("\n");
const toolPaths = chains
  .map(
    (chain) =>
      `<polyline points="${chain.points.map(([x, y]) => `${sx(x)},${sy(y)}`).join(" ")}" fill="none" stroke="#c8a000" stroke-width="1.2"/>`,
  )
  .join("\n");

const out = path.join(__dirname, `kind-${sampleName}-${kind}-${engine}.svg`);
fs.writeFileSync(
  out,
  `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><rect width="1000" height="1000" fill="white"/>\n${copperPaths}\n${toolPaths}\n</svg>`,
);
console.log(`wrote ${out}`);

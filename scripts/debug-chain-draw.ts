/**
 * Draw a single plan chain by index.
 * Usage: npx tsx scripts/debug-chain-draw.ts <sample> <chainIndex>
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
const [sampleName, idxS] = process.argv.slice(2);
const idx = Number(idxS);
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

const plan = buildCamPlan(model, params, { algorithm: "offset", fillEngine: "v2" });
const chain = plan.fill.chains[idx];
console.log(`chain ${idx}: pts=${chain.points.length} kind=${(chain as { kind?: string }).kind}`);

const xs = chain.points.map(([x]) => x);
const ys = chain.points.map(([, y]) => y);
const bb = {
  minX: Math.min(...xs) - 0.3,
  minY: Math.min(...ys) - 0.3,
  maxX: Math.max(...xs) + 0.3,
  maxY: Math.max(...ys) + 0.3,
};
const w = bb.maxX - bb.minX;
const h = bb.maxY - bb.minY;
const sx = (x: number) => (((x - bb.minX) / w) * 1000).toFixed(2);
const sy = (y: number) => ((1 - (y - bb.minY) / h) * 1000).toFixed(2);

const copperPolys = unionPolygons(flattened.islands.flatMap((i) => i.contours));
const copperPaths = copperPolys
  .map(
    (poly) =>
      `<polygon points="${poly.map(([x, y]) => `${sx(x)},${sy(y)}`).join(" ")}" fill="none" stroke="#0a0" stroke-width="1"/>`,
  )
  .join("\n");
const path2 = `<polyline points="${chain.points.map(([x, y]) => `${sx(x)},${sy(y)}`).join(" ")}" fill="none" stroke="#c8a000" stroke-width="2"/>`;

const out = path.join(__dirname, `chain-${sampleName}-${idx}.svg`);
fs.writeFileSync(
  out,
  `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><rect width="1000" height="1000" fill="white"/>\n${copperPaths}\n${path2}\n</svg>`,
);
console.log(`wrote ${out}`);

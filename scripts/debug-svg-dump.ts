/**
 * Dump v2 offset toolpaths to SVG for visual inspection.
 * Usage: npx tsx scripts/debug-svg-dump.ts <sampleName> [layerType] [engine] [minX maxX minY maxY]
 *   layerType: copper (default) | silkscreen | mask | outline
 *   engine: v2 (default) | legacy | hatch
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { buildCamPlan, type CamPlanOptions } from "../src/lib/cam/camPlan.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { buildLayerModel } from "../src/lib/layer/index.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sampleName = process.argv[2] ?? "Gerber_Water-sensor";
const layerType = process.argv[3] ?? "copper";
const engine = process.argv[4] ?? "v2";
const crop = process.argv[5]
  ? {
      minX: Number(process.argv[5]),
      maxX: Number(process.argv[6]),
      minY: Number(process.argv[7]),
      maxY: Number(process.argv[8]),
    }
  : null;

const samplePath = path.join(__dirname, "../samples", sampleName);
const files = fs
  .readdirSync(samplePath)
  .filter((name) => /\.(g[a-z0-9]+|drl|xln|txt)$/i.test(name) && !name.startsWith("."))
  .filter((name) => !/^(how-to|readme)/i.test(name))
  .map((name) => path.join(samplePath, name));

const readResult = await read(files);
const plotResult = plot(readResult);
const layer =
  readResult.layers.find((l) => l.type === layerType && l.side === "top") ??
  readResult.layers.find((l) => l.type === layerType);
if (!layer) {
  throw new Error(`no ${layerType} layer; have: ${readResult.layers.map((l) => l.type).join(", ")}`);
}
const parseTree = readResult.parseTreesById[layer.id];
const plotTree = plotResult.plotTreesById[layer.id];

const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.3), "mm");
const params = buildExposureCamParams(pitch, mmToSourceUnits(0.1, "mm"));
const model = buildLayerModel(layer.id, parseTree, plotTree, pitch);
const options: CamPlanOptions =
  engine === "hatch"
    ? { algorithm: "hatch", layerType: layer.type }
    : { algorithm: "offset", fillEngine: engine as "v2" | "legacy", layerType: layer.type };
const plan = buildCamPlan(model, params, options);

const b = crop ?? plan.flattened.bounds;
const w = b.maxX - b.minX;
const h = b.maxY - b.minY;

const inCrop = (x: number, y: number) =>
  x >= b.minX - w * 0.05 && x <= b.maxX + w * 0.05 && y >= b.minY - h * 0.05 && y <= b.maxY + h * 0.05;

const strokeW = Math.max(pitch * 0.5, w / 800);

let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.minX} ${-b.maxY} ${w} ${h}" width="1400">\n`;
svg += `<rect x="${b.minX}" y="${-b.maxY}" width="${w}" height="${h}" fill="#101418"/>\n`;

svg += `<g fill="none" stroke="#3a5a40" stroke-width="${strokeW * 0.6}">\n`;
for (const island of plan.flattened.islands) {
  for (const contour of island.contours) {
    const pts = contour.map(([x, y]) => `${x.toFixed(4)},${(-y).toFixed(4)}`).join(" ");
    svg += `<polygon points="${pts}"/>\n`;
  }
}
svg += `</g>\n`;

svg += `<g fill="none" stroke="#ffd166" stroke-width="${strokeW}" stroke-linecap="round">\n`;
for (const chain of plan.fill.chains) {
  const pts = chain.points.filter(([x, y]) => inCrop(x, y));
  if (pts.length < 2) continue;
  const d = pts.map(([x, y]) => `${x.toFixed(4)},${(-y).toFixed(4)}`).join(" ");
  svg += `<polyline points="${d}"/>\n`;
}
svg += `</g>\n</svg>\n`;

const out = path.join(__dirname, `dump-${sampleName}-${layerType}-${engine}.svg`);
fs.writeFileSync(out, svg);
console.log("wrote", out, {
  layer: layer.type,
  engine,
  chains: plan.fill.chains.length,
  bounds: plan.flattened.bounds,
});

/**
 * Find plan chains passing near a point; print kind and stats.
 * Usage: npx tsx scripts/debug-chain-at.ts <sample> <px> <py> [radius]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { buildCamPlan } from "../src/lib/cam/camPlan.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { buildLayerModel } from "../src/lib/layer/index.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const [sampleName, pxS, pyS, rS] = process.argv.slice(2);
const [px, py, radius] = [pxS, pyS, rS ?? "0.3"].map(Number);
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

const plan = buildCamPlan(model, params, { algorithm: "offset", fillEngine: "v2" });

console.log(`chains total=${plan.fill.chains.length}, query (${px},${py}) r=${radius}`);
plan.fill.chains.forEach((chain, i) => {
  let minD = Infinity;
  let minPt: [number, number] | null = null;
  for (const [x, y] of chain.points) {
    const d = Math.hypot(x - px, y - py);
    if (d < minD) {
      minD = d;
      minPt = [x, y];
    }
  }
  if (minD <= radius) {
    const kind = (chain as { kind?: string }).kind ?? "?";
    const xs = chain.points.map(([x]) => x);
    const ys = chain.points.map(([, y]) => y);
    console.log(
      `chain ${i}: kind=${kind} pts=${chain.points.length} minDist=${minD.toFixed(3)} at (${minPt![0].toFixed(2)},${minPt![1].toFixed(2)}) bbox=(${Math.min(...xs).toFixed(2)},${Math.min(...ys).toFixed(2)})-(${Math.max(...xs).toFixed(2)},${Math.max(...ys).toFixed(2)})`,
    );
  }
});

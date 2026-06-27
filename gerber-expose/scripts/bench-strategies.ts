import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot, renderLayers } from "@tracespace/core";

import { planExposureFromLayer } from "../src/lib/cam/exposure.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const filePaths = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(filePaths);
const plotResult = plot(readResult);
const renderLayersResult = renderLayers(plotResult);
const top = readResult.layers.find((layer) => layer.type === "copper" && layer.side === "top")!;

const baseSettings = {
  autoPitch: true,
  spotDiameterMm: 0.1,
  overlapRatio: 0.45,
  rasterDpi: 800,
  feedRate: 3000,
  laserPower: 800,
  travelFeed: 8000,
  sMax: 1000,
  header: ["G21", "G90"],
};

for (const strategy of ["auto", "concentric", "raster", "vector"] as const) {
  const t0 = performance.now();
  const plan = planExposureFromLayer(plotResult, renderLayersResult, top.id, {
    ...baseSettings,
    strategy,
  });
  const ms = (performance.now() - t0).toFixed(0);
  console.log(strategy, {
    ms,
    polygons: plan.polygons.length,
    chains: plan.toolpathChains.length,
    engraveLines: plan.engraveLineCount,
    gcodeLines: plan.job.lineCount,
  });
}

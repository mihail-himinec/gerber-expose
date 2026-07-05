import fs from "node:fs";
import path from "node:path";
import { read, plot } from "@tracespace/core";

import { planDrillFromLayer } from "../src/lib/cam/drillPlan.ts";
import { buildGcodeSimMotion } from "../src/lib/cam/gcodeSimTiming.ts";
import { detectSourceUnits } from "../src/lib/gerber/sourceUnits.ts";

const sampleId = process.argv[2] ?? "clockblock";
const tool = process.argv[3] === "mill" ? "mill" : "laser";
const dir = path.join(process.cwd(), "samples", sampleId);
const gerberExt = /\.(gtl|gbl|gto|gbo|gts|gbs|gtp|gbp|gko|gdl|drl|pho|gbr)$/i;
const files = fs
  .readdirSync(dir)
  .filter((name) => gerberExt.test(name))
  .map((name) => path.join(dir, name));

const readResult = await read(files);
const plotResult = plot(readResult);
const drill = readResult.layers.find((l) => l.type === "drill");
if (!drill) {
  console.error("no drill layer");
  process.exit(1);
}

const units = detectSourceUnits(plotResult, readResult, plotResult.viewBox);
const travelFeed = Number(process.argv[5] ?? 8000);
const plan = planDrillFromLayer(
  plotResult,
  drill.id,
  readResult.layers,
  units,
  {
    tool,
    drillDwellMs: 120,
    spotDiameterMm: 0.1,
    laserPower: 800,
    sMax: 1000,
    safeZMm: 2,
    cutDepthMm: 1.8,
    peckDepthMm: 0.6,
    plungeFeedMm: 120,
    toolDiameterMm: Number(process.argv[4] ?? 0.8),
    spindleRpm: 12000,
    travelFeed,
  },
);

const motion = buildGcodeSimMotion(plan.job.gcode, {
  travelFeed,
  cutFeed: tool === "mill" ? 120 : 3000,
  plungeFeed: 120,
});

const kinds = plan.displayChains.reduce<Record<string, number>>((acc, chain) => {
  const key = chain.kind ?? "none";
  acc[key] = (acc[key] ?? 0) + 1;
  return acc;
}, {});

console.log(
  JSON.stringify(
    {
      tool,
      layer: drill.filename,
      drillFit: plan.drillFit,
      holes: plan.engraveLineCount,
      chains: plan.job.chainCount,
      previewKinds: kinds,
      simDurationSec: motion.totalTimeSec,
      gcodeLines: plan.job.lineCount,
      bounds: plan.job.bounds,
      sample: plan.job.gcode.split("\n").slice(0, 12),
    },
    null,
    2,
  ),
);

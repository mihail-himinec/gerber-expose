/**
 * Compare legacy vs v2 fill engines on sample boards.
 * Usage: npx tsx scripts/debug-fill-engine-compare.ts
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { buildCamPlan } from "../src/lib/cam/camPlan.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { countEngraveLines } from "../src/lib/cam/serpentine.ts";
import { buildLayerModel } from "../src/lib/layer/index.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");

function listSampleDirs(): string[] {
  if (!fs.existsSync(samplesDir)) {
    return [];
  }
  return fs
    .readdirSync(samplesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(samplesDir, entry.name));
}

function gerberFilesIn(dir: string): string[] {
  return fs
    .readdirSync(dir)
    .filter((name) => {
      if (name.startsWith(".")) return false;
      const lower = name.toLowerCase();
      if (lower.startsWith("how-to") || lower.startsWith("readme")) return false;
      return /\.(g[a-z0-9]+|drl|xln|txt)$/i.test(name);
    })
    .map((name) => path.join(dir, name));
}

async function compareSample(samplePath: string): Promise<void> {
  const files = gerberFilesIn(samplePath);
  if (files.length === 0) {
    return;
  }

  const readResult = await read(files);
  const plotResult = plot(readResult);
  const copper = readResult.layers.find((layer) => layer.type === "copper" && layer.side === "top");
  if (!copper) {
    console.log(`skip ${path.basename(samplePath)} — no top copper`);
    return;
  }

  const parseTree = readResult.parseTreesById[copper.id];
  const plotTree = plotResult.plotTreesById[copper.id];
  if (!parseTree || !plotTree) {
    return;
  }

  const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.3), "mm");
  const params = buildExposureCamParams(pitch, mmToSourceUnits(0.1, "mm"));
  const model = buildLayerModel(copper.id, parseTree, plotTree, pitch);

  const legacy = buildCamPlan(model, params, {
    algorithm: "offset",
    fillEngine: "legacy",
  });
  const v2 = buildCamPlan(model, params, {
    algorithm: "offset",
    fillEngine: "v2",
  });
  const hatch = buildCamPlan(model, params, {
    algorithm: "hatch",
    fillEngine: "v2",
  });

  const name = path.basename(samplePath);
  console.log(`\n=== ${name} / ${copper.filename} ===`);
  console.log({
    usesClear: model.polarity.usesClear,
    islands: v2.flattened.islands.length,
    legacy: {
      chains: legacy.fill.chains.length,
      lines: countEngraveLines(legacy.fill.chains),
      lengthMm: totalChainLength(legacy.fill.chains).toFixed(1),
      pours: legacy.fill.serpentineRegions,
      traces: legacy.fill.traceRegions,
      pads: legacy.fill.concentricRegions,
    },
    v2: {
      chains: v2.fill.chains.length,
      lines: countEngraveLines(v2.fill.chains),
      lengthMm: totalChainLength(v2.fill.chains).toFixed(1),
      pours: v2.fill.serpentineRegions,
      traces: v2.fill.traceRegions,
      pads: v2.fill.concentricRegions,
    },
    hatchRef: {
      chains: hatch.fill.chains.length,
      lengthMm: totalChainLength(hatch.fill.chains).toFixed(1),
    },
  });
}

function totalChainLength(chains: { points: [number, number][] }[]): number {
  let total = 0;
  for (const chain of chains) {
    for (let i = 1; i < chain.points.length; i += 1) {
      total += Math.hypot(
        chain.points[i][0] - chain.points[i - 1][0],
        chain.points[i][1] - chain.points[i - 1][1],
      );
    }
  }
  return total;
}

const dirs = listSampleDirs();
if (dirs.length === 0) {
  // flat samples folder
  const files = gerberFilesIn(samplesDir);
  if (files.length > 0) {
    await compareSample(samplesDir);
  } else {
    console.log("No samples found");
  }
} else {
  for (const dir of dirs) {
    await compareSample(dir);
  }
}

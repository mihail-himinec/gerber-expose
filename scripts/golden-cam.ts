/**
 * Golden fingerprints for own plotter + CAM planning.
 *
 * Usage:
 *   npx tsx scripts/golden-cam.ts           # compare vs testdata/golden/
 *   npx tsx scripts/golden-cam.ts --update  # rewrite baselines
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { initClipper } from "../src/lib/cam/clipperKernel";
import { DEFAULT_EXPOSURE_SETTINGS } from "../src/lib/cam/defaultSettings";
import { planDrillFromLayer } from "../src/lib/cam/drillPlan";
import { planExposureFromLayer } from "../src/lib/cam/exposure";
import { planOutlineFromLayer } from "../src/lib/cam/outlinePlan";
import { buildFlattenedLayersById } from "../src/lib/gerber/buildFlattenedLayers";
import { isDrillLayer, isGcodeLayer, isOutlineLayer } from "../src/lib/gerber/exposureLayer";
import { identifyLayers } from "../src/lib/gerber/own/identifyLayers";
import { boardSize, readPlotSources, type OwnedLayer } from "../src/lib/gerber/own/readPlot";
import { viewBoxFromSize } from "../src/lib/gerber/own/renderSvg";
import { detectSourceUnits } from "../src/lib/gerber/sourceUnits";
import type { FlattenedLayer } from "../src/lib/layer";
import type { PlotResult, ReadResult } from "../src/lib/gerber/types";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SAMPLES_DIR = path.join(ROOT, "samples");
const GOLDEN_DIR = path.join(ROOT, "testdata", "golden");
const WASM_PATH = path.join(ROOT, "clipper-wasm", "pkg", "clipper_wasm_bg.wasm");

const GERBER_EXT = /\.(gtl|gbl|gto|gbo|gts|gbs|gtp|gbp|gko|gdl|drl|pho|gbr)$/i;

type FlattenFp = {
  islandCount: number;
  contourCount: number;
  pointCount: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
};

type PlanFp = {
  kind: "exposure" | "drill" | "outline";
  layerId: string;
  engraveLineCount: number;
  chainCount: number;
  ringCount: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  gcodeSha256: string;
};

type SampleGolden = {
  sampleId: string;
  layerCount: number;
  flatten: Record<string, FlattenFp>;
  plans: PlanFp[];
};

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

function flattenFingerprint(layer: FlattenedLayer): FlattenFp {
  let contourCount = 0;
  let pointCount = 0;
  for (const island of layer.islands) {
    contourCount += island.contours.length;
    for (const contour of island.contours) {
      pointCount += contour.length;
    }
  }
  const { minX, minY, maxX, maxY } = layer.bounds;
  return {
    islandCount: layer.islands.length,
    contourCount,
    pointCount,
    bounds: {
      minX: round4(minX),
      minY: round4(minY),
      maxX: round4(maxX),
      maxY: round4(maxY),
    },
  };
}

function listSampleIds(): string[] {
  return readdirSync(SAMPLES_DIR)
    .filter((name) => {
      const full = path.join(SAMPLES_DIR, name);
      return statSync(full).isDirectory();
    })
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

function loadSampleSources(sampleId: string): Array<{ filename: string; text: string }> {
  const dir = path.join(SAMPLES_DIR, sampleId);
  const sources: Array<{ filename: string; text: string }> = [];
  for (const name of readdirSync(dir)) {
    if (!GERBER_EXT.test(name)) {
      continue;
    }
    sources.push({
      filename: name,
      text: readFileSync(path.join(dir, name), "utf8"),
    });
  }
  if (sources.length === 0) {
    throw new Error(`No Gerber files in samples/${sampleId}`);
  }
  sources.sort((a, b) => a.filename.localeCompare(b.filename));
  return sources;
}

function loadProject(sampleId: string): {
  readResult: ReadResult;
  plotResult: PlotResult;
  viewBox: [number, number, number, number];
  sourceUnits: ReturnType<typeof detectSourceUnits>;
  flattened: Record<string, FlattenedLayer>;
} {
  const sources = loadSampleSources(sampleId);
  const identities = identifyLayers(sources.map((s) => s.filename));
  const attempts = readPlotSources(sources, identities);
  if (attempts.length === 0 || attempts.some((layer) => !layer)) {
    throw new Error(`Failed to plot sample ${sampleId}`);
  }
  const owned = attempts as OwnedLayer[];
  const layers = owned.map((item) => item.layer);
  const readResult: ReadResult = {
    layers,
    parseTreesById: Object.fromEntries(owned.map((item) => [item.layer.id, item.parseTree])),
  };
  const plotResult: PlotResult = {
    layers,
    plotTreesById: Object.fromEntries(owned.map((item) => [item.layer.id, item.plotTree])),
    boardShape: {
      size: boardSize(owned),
      regions: [],
      openPaths: [],
      failureReason: "noClosedRegionsFound",
    },
  };
  const viewBox = viewBoxFromSize(plotResult.boardShape.size);
  const sourceUnits = detectSourceUnits(plotResult, readResult, viewBox);
  const flattened = buildFlattenedLayersById(readResult, plotResult, sourceUnits);
  return { readResult, plotResult, viewBox, sourceUnits, flattened };
}

/** Prefer top copper, then any copper; always include first usable drill + outline. */
function selectPlanLayers(layers: ReadResult["layers"], plotResult: PlotResult) {
  const gcode = layers.filter(isGcodeLayer);
  const topCopper = gcode.find((l) => l.type === "copper" && l.side === "top");
  const anyCopper = gcode.find((l) => l.type === "copper");
  const copper = topCopper ?? anyCopper;
  const drill = gcode.find(isDrillLayer);
  const outline = gcode.find(isOutlineLayer);
  const picked = [copper, drill, outline].filter(Boolean) as typeof layers;
  // Dedupe by id while preserving order.
  const seen = new Set<string>();
  return picked.filter((layer) => {
    if (seen.has(layer.id)) {
      return false;
    }
    seen.add(layer.id);
    return plotResult.plotTreesById[layer.id] != null;
  });
}

function planFingerprint(
  kind: PlanFp["kind"],
  layerId: string,
  plan: {
    engraveLineCount: number;
    job: { chainCount: number; bounds: PlanFp["bounds"]; gcode: string };
    debug: { ringCount: number };
  },
): PlanFp {
  const { minX, minY, maxX, maxY } = plan.job.bounds;
  return {
    kind,
    layerId,
    engraveLineCount: plan.engraveLineCount,
    chainCount: plan.job.chainCount,
    ringCount: plan.debug.ringCount,
    bounds: {
      minX: round4(minX),
      minY: round4(minY),
      maxX: round4(maxX),
      maxY: round4(maxY),
    },
    gcodeSha256: createHash("sha256").update(plan.job.gcode).digest("hex"),
  };
}

function buildSampleGolden(sampleId: string): SampleGolden {
  const { readResult, plotResult, viewBox, sourceUnits, flattened } = loadProject(sampleId);
  const flatten: Record<string, FlattenFp> = {};
  for (const [layerId, layer] of Object.entries(flattened)) {
    flatten[layerId] = flattenFingerprint(layer);
  }

  const plans: PlanFp[] = [];
  for (const layer of selectPlanLayers(readResult.layers, plotResult)) {
    const settings = { ...DEFAULT_EXPOSURE_SETTINGS };
    if (isOutlineLayer(layer)) {
      const plan = planOutlineFromLayer(
        plotResult,
        layer.id,
        readResult.layers,
        sourceUnits,
        settings,
      );
      plans.push(planFingerprint("outline", layer.id, plan));
    } else if (isDrillLayer(layer)) {
      const plan = planDrillFromLayer(
        plotResult,
        layer.id,
        readResult.layers,
        sourceUnits,
        settings,
      );
      plans.push(planFingerprint("drill", layer.id, plan));
    } else {
      const plan = planExposureFromLayer(
        plotResult,
        layer.id,
        viewBox,
        sourceUnits,
        settings,
        readResult.layers,
        readResult,
        false,
      );
      plans.push(planFingerprint("exposure", layer.id, plan));
    }
  }

  return {
    sampleId,
    layerCount: readResult.layers.length,
    flatten,
    plans,
  };
}

function goldenPath(sampleId: string): string {
  return path.join(GOLDEN_DIR, `${sampleId}.json`);
}

function stableStringify(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function diffGolden(expected: SampleGolden, actual: SampleGolden): string[] {
  const diffs: string[] = [];
  if (expected.layerCount !== actual.layerCount) {
    diffs.push(`layerCount: ${expected.layerCount} → ${actual.layerCount}`);
  }
  const flattenKeys = new Set([
    ...Object.keys(expected.flatten),
    ...Object.keys(actual.flatten),
  ]);
  for (const key of [...flattenKeys].sort()) {
    const a = expected.flatten[key];
    const b = actual.flatten[key];
    if (!a) {
      diffs.push(`flatten +${key}`);
      continue;
    }
    if (!b) {
      diffs.push(`flatten -${key}`);
      continue;
    }
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      diffs.push(`flatten ${key}`);
    }
  }
  const planLen = Math.max(expected.plans.length, actual.plans.length);
  for (let i = 0; i < planLen; i += 1) {
    const a = expected.plans[i];
    const b = actual.plans[i];
    if (!a) {
      diffs.push(`plan +[${i}] ${b.kind}:${b.layerId}`);
      continue;
    }
    if (!b) {
      diffs.push(`plan -[${i}] ${a.kind}:${a.layerId}`);
      continue;
    }
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      diffs.push(`plan [${i}] ${a.kind}:${a.layerId}`);
    }
  }
  return diffs;
}

async function main(): Promise<void> {
  const update = process.argv.includes("--update");
  if (!existsSync(WASM_PATH)) {
    throw new Error(`Missing wasm at ${WASM_PATH}; run npm run build:clipper first`);
  }
  await initClipper(readFileSync(WASM_PATH));

  if (update && !existsSync(GOLDEN_DIR)) {
    mkdirSync(GOLDEN_DIR, { recursive: true });
  }

  const sampleIds = listSampleIds();
  let failed = 0;
  let updated = 0;

  for (const sampleId of sampleIds) {
    process.stdout.write(`golden ${sampleId} ... `);
    let actual: SampleGolden;
    try {
      actual = buildSampleGolden(sampleId);
    } catch (err) {
      failed += 1;
      console.log("ERROR");
      console.error(`  ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }

    const outPath = goldenPath(sampleId);
    if (update || !existsSync(outPath)) {
      writeFileSync(outPath, stableStringify(actual));
      updated += 1;
      console.log(update ? "updated" : "wrote");
      continue;
    }

    const expected = JSON.parse(readFileSync(outPath, "utf8")) as SampleGolden;
    const diffs = diffGolden(expected, actual);
    if (diffs.length === 0) {
      console.log("ok");
    } else {
      failed += 1;
      console.log("FAIL");
      for (const line of diffs) {
        console.error(`  ${line}`);
      }
    }
  }

  console.log(
    update
      ? `\nUpdated ${updated}/${sampleIds.length} golden files in testdata/golden/`
      : `\n${sampleIds.length - failed}/${sampleIds.length} samples matched`,
  );
  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

import fs from "fs";
import path from "path";
import { read, plot } from "@tracespace/core";

import { buildCamPlan } from "../src/lib/cam/camPlan";
import { buildExposureCamParams } from "../src/lib/cam/exposurePitch";
import { buildLayerModel, flattenLayerModel, parseTreeUsesClearPolarity } from "../src/lib/layer";
import { countElementsByKind } from "../src/lib/cam/exposureElements";

const sampleId = process.argv[2] ?? "Gerber_ColorMusic-PCB_ColorMusic-PCB_2026-06-29";
const layerName = process.argv[3] ?? "TopLayer";
const dir = path.join(process.cwd(), "samples", sampleId);
const gerberExt = /\.(gtl|gbl|gto|gbo|gts|gbs|gtp|gbp|gko|gdl|drl|pho|gbr)$/i;
const files = fs
  .readdirSync(dir)
  .filter((name) => gerberExt.test(name))
  .map((name) => path.join(dir, name));

if (files.length === 0) {
  console.error("no Gerber files in", dir);
  process.exit(1);
}

const readResult = await read(files);
const plotResult = plot(readResult);
const layer = readResult.layers.find((l) => l.filename?.includes(layerName));
if (!layer) {
  console.error("layer not found:", layerName);
  process.exit(1);
}

const plotTree = plotResult.plotTreesById[layer.id];
const parseTree = readResult.parseTreesById[layer.id];
const pitch = 0.004;
const params = buildExposureCamParams(pitch, pitch * 0.5);

const model = buildLayerModel(layer.id, parseTree, plotTree, pitch);
const flat = flattenLayerModel(model, pitch);
const camPlan = buildCamPlan(model, params, { margin: 0, algorithm: "hatch" });

const bySource = flat.islands.reduce<Record<string, number>>((acc, island) => {
  acc[island.source] = (acc[island.source] ?? 0) + 1;
  return acc;
}, {});

const elementCounts = countElementsByKind(model.elements);

console.log(
  JSON.stringify(
    {
      pipeline: "parse → LayerModel → flatten → CamPlan → G-code",
      sampleId,
      layer: layer.filename,
      hasLpc: parseTreeUsesClearPolarity(parseTree),
      elements: elementCounts,
      islandCount: flat.islands.length,
      bySource,
      cam: {
        hatchChains: camPlan.fill.chains.length,
        regions: camPlan.fill.regionCount,
        traceRegions: camPlan.fill.traceRegions,
        pourRegions: camPlan.fill.serpentineRegions,
      },
      bounds: flat.bounds,
    },
    null,
    2,
  ),
);

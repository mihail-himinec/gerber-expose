/**
 * Generate help-doc process-mode SVGs from a real KiCad sample (mchck).
 *
 * Usage: npx tsx scripts/generateHelpModeSvgs.ts
 */
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { plot, read, renderFragments } from "@tracespace/core";

import { buildCamPlan } from "../src/lib/cam/camPlan";
import { buildCamLayerContent } from "../src/lib/cam/hatchOverlay";
import type { ProcessMode } from "../src/lib/cam/processMode";
import type { EngraveChain } from "../src/lib/cam/serpentine";
import type { Point } from "../src/lib/cam/extractGeometry";
import { buildExposureCamParams } from "../src/lib/cam/exposurePitch";
import { detectSourceUnits, mmToSourceUnits } from "../src/lib/gerber/sourceUnits";
import { buildLayerModel } from "../src/lib/layer";

const SAMPLE_DIR = join(process.cwd(), "samples/mchck");
const OUT_DIR = join(process.cwd(), "public/help");

/** Coarser than production — help illustrations, not burn quality. */
const SPOT_MM = 0.28;
const PITCH_MM = 0.24;

function boundsOfChains(chains: EngraveChain[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let any = false;
  for (const chain of chains) {
    for (const [x, y] of chain.points) {
      any = true;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return any ? { minX, minY, maxX, maxY } : null;
}

function cropFromBounds(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
): { x: number; y: number; w: number; h: number } {
  const bw = bounds.maxX - bounds.minX;
  const bh = bounds.maxY - bounds.minY;
  // Center-left third — usually denser pads on mchck-style boards.
  const w = Math.max(bw * 0.42, bw * 0.2);
  const h = Math.max(bh * 0.55, bh * 0.25);
  const x = bounds.minX + bw * 0.08;
  const y = bounds.minY + bh * 0.2;
  return { x, y, w: Math.min(w, bw * 0.9), h: Math.min(h, bh * 0.85) };
}

const MODES: Array<{ id: ProcessMode; file: string; title: string }> = [
  { id: "engrave", file: "mode-positive.svg", title: "Positive" },
  { id: "clear", file: "mode-negative.svg", title: "Negative" },
  { id: "isolation", file: "mode-isolation.svg", title: "Isolation" },
];

function flipYChains(chains: EngraveChain[]): EngraveChain[] {
  return chains.map((chain) => ({
    ...chain,
    points: chain.points.map(([x, y]) => [x, -y] as Point),
  }));
}

function loadSamplePaths(dir: string): string[] {
  return readdirSync(dir).map((name) => join(dir, name));
}

function chainInCrop(
  chain: EngraveChain,
  crop: { x: number; y: number; w: number; h: number },
): boolean {
  const { x, y, w, h } = crop;
  return chain.points.some(([px, py]) => px >= x && px <= x + w && py >= y && py <= y + h);
}

function composeHelpSvg(
  crop: { x: number; y: number; w: number; h: number },
  toolpathSvg: string,
  title: string,
): string {
  const { x, y, w, h } = crop;
  const stroke = Math.max(w, h) * 0.0055;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" role="img" aria-label="${title}">
  <title>${title} — MC HCK (KiCad) top copper, hatch toolpath</title>
  <defs>
    <style>
      .cam-engrave, .cam-stroke-open, .cam-stroke-closed {
        stroke: #5ec8ff;
        stroke-width: ${stroke};
        stroke-linecap: round;
        stroke-linejoin: round;
        fill: none;
      }
      .cam-trace-fill {
        stroke: #8adbff;
        stroke-width: ${stroke * 1.3};
        stroke-linecap: round;
        stroke-linejoin: round;
        fill: none;
        opacity: 0.92;
      }
      .cam-travel { display: none; }
    </style>
    <clipPath id="crop"><rect x="${x}" y="${y}" width="${w}" height="${h}"/></clipPath>
  </defs>
  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#0d1218"/>
  <g clip-path="url(#crop)">${toolpathSvg}</g>
</svg>
`;
}

async function main(): Promise<void> {
  mkdirSync(OUT_DIR, { recursive: true });
  const files = loadSamplePaths(SAMPLE_DIR);
  const readResult = await read(files);
  const plotResult = plot(readResult);
  const fragments = renderFragments(plotResult);
  const viewBox = fragments.boardShapeRenderFragment.viewBox as [
    number,
    number,
    number,
    number,
  ];
  const sourceUnits = detectSourceUnits(plotResult, readResult, viewBox);

  const copperLayer =
    plotResult.layers.find((layer) => layer.type === "copper" && layer.side === "top") ??
    plotResult.layers.find((layer) => layer.type === "copper");
  if (!copperLayer) {
    throw new Error("No copper layer in mchck sample");
  }

  const parseTree = readResult.parseTreesById[copperLayer.id];
  const plotTree = plotResult.plotTreesById[copperLayer.id];
  if (!parseTree || !plotTree) {
    throw new Error(`Missing trees for ${copperLayer.id}`);
  }

  const pitch = mmToSourceUnits(PITCH_MM, sourceUnits);
  const spot = mmToSourceUnits(SPOT_MM, sourceUnits);
  const params = buildExposureCamParams(pitch, spot);
  const model = buildLayerModel(copperLayer.id, parseTree, plotTree, pitch);

  // Derive crop from positive hatch bounds so all three modes share the same window.
  const engravePlan = buildCamPlan(model, params, {
    algorithm: "hatch",
    processMode: "engrave",
    layerType: copperLayer.type,
  });
  const engraveDisplay = flipYChains(engravePlan.fill.chains);
  const bounds = boundsOfChains(engraveDisplay);
  if (!bounds) {
    throw new Error("No engrave chains to crop");
  }
  const crop = cropFromBounds(bounds);
  console.log("crop", crop, "bounds", bounds);

  for (const mode of MODES) {
    const plan =
      mode.id === "engrave"
        ? engravePlan
        : buildCamPlan(model, params, {
            algorithm: "hatch",
            processMode: mode.id,
            clearBorder: mmToSourceUnits(0.6, sourceUnits),
            isolationPasses: 2,
            layerType: copperLayer.type,
          });
    const displayChains = flipYChains(plan.fill.chains).filter((chain) =>
      chainInCrop(chain, crop),
    );
    const toolpath = buildCamLayerContent({
      chains: displayChains,
      showTravel: false,
    });
    const svg = composeHelpSvg(crop, toolpath, mode.title);
    writeFileSync(join(OUT_DIR, mode.file), svg, "utf8");
    console.log(`wrote ${mode.file} (${displayChains.length} chains in crop)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

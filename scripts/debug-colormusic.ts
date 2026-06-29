import fs from "fs";
import path from "path";
import {
  plot,
  read,
  renderBoard,
  renderFragments,
  renderLayers,
  stringifySvg,
} from "@tracespace/core";
import {
  IMAGE_PATH,
  IMAGE_REGION,
  IMAGE_SHAPE,
  RECTANGLE,
  type ImageGraphic,
} from "@tracespace/plotter";

import {
  buildLayerRenderContent,
  composeBoardSvg,
  shouldUseCompositeBoard,
} from "../src/lib/gerber/composeBoard";
import { buildFlattenedLayersById } from "../src/lib/gerber/buildFlattenedLayers";
import { detectSourceUnits, viewBoxToMm } from "../src/lib/gerber/sourceUnits";
import { buildBoardScene } from "../src/lib/viewer/boardScene";
import { boardPixelSize } from "../src/lib/viewer/displayScale";
import {
  boundingBox,
  pathSubchainsFromSegments,
  shapeToPolygon,
} from "../src/lib/cam/extractGeometry";
import { parseTreeUsesClearPolarity } from "../src/lib/layer";
import type { GerberProject } from "../src/lib/gerber/types";

const sampleId = "Gerber_ColorMusic-PCB_ColorMusic-PCB_2026-06-29";
const dir = path.join(process.cwd(), "samples", sampleId);
const gerberExt = /\.(gtl|gbl|gto|gbo|gts|gbs|gtp|gbp|gko|gdl|drl|pho|gbr)$/i;
const files = fs
  .readdirSync(dir)
  .filter((name) => gerberExt.test(name))
  .map((name) => path.join(dir, name));

function countSvgPaths(svg: string): number {
  return (svg.match(/<path\b/gi) ?? []).length;
}

function graphicBounds(graphic: ImageGraphic): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} | null {
  switch (graphic.type) {
    case IMAGE_SHAPE: {
      const poly = shapeToPolygon(graphic.shape);
      if (!poly || poly.length < 3) return null;
      return boundingBox([poly]);
    }
    case IMAGE_PATH: {
      const chains = pathSubchainsFromSegments(graphic.segments);
      if (chains.length === 0) return null;
      return boundingBox(chains);
    }
    case IMAGE_REGION: {
      const chains = pathSubchainsFromSegments(graphic.segments);
      if (chains.length === 0) return null;
      return boundingBox(chains);
    }
    default:
      return null;
  }
}

function intersectsRect(
  box: { minX: number; minY: number; maxX: number; maxY: number },
  rect: { minX: number; minY: number; maxX: number; maxY: number },
): boolean {
  return !(box.maxX < rect.minX || box.minX > rect.maxX || box.maxY < rect.minY || box.minY > rect.maxY);
}

const readResult = await read(files);
const plotResult = plot(readResult);
const renderLayersResult = renderLayers(plotResult);
const boardResult = renderBoard(renderLayersResult);
const fragments = renderFragments(plotResult);
const viewBox = fragments.boardShapeRenderFragment.viewBox as [number, number, number, number];
const sourceUnits = detectSourceUnits(plotResult, readResult, viewBox);
const flattenedLayersById = buildFlattenedLayersById(readResult, plotResult, sourceUnits);
const layerRenderContent = buildLayerRenderContent(renderLayersResult);
const { widthPx, heightPx } = boardPixelSize(viewBox, sourceUnits);
const [, , widthMm, heightMm] = viewBoxToMm(viewBox, sourceUnits);

const lines: string[] = [];
const push = (line = "") => lines.push(line);

push("=== ColorMusic PCB debug ===");
push(`sample: ${sampleId}`);
push(`files: ${files.length}`);
push("");
push("--- Board framing ---");
push(`sourceUnits: ${sourceUnits}`);
push(`viewBox: ${viewBox.join(" ")}`);
push(`boardMm: ${widthMm.toFixed(4)} x ${heightMm.toFixed(4)}`);
push(`boardPx: ${widthPx} x ${heightPx} (@100px/mm)`);
push("");

push("--- Per layer ---");
for (const layer of readResult.layers) {
  const flat = flattenedLayersById[layer.id];
  const renderLen = layerRenderContent[layer.id]?.length ?? 0;
  const bySource =
    flat?.islands.reduce<Record<string, number>>((acc, island) => {
      acc[island.source] = (acc[island.source] ?? 0) + 1;
      return acc;
    }, {}) ?? {};
  push(
    `${(layer.type ?? "?").padEnd(10)} ${(layer.filename ?? layer.id).padEnd(36)} islands=${flat?.islands.length ?? "MISSING"} strokeOnly=${flat?.strokeOnly === true} renderLen=${renderLen} sources=${JSON.stringify(bySource)}`,
  );
}
push("");

const project = {
  readResult,
  plotResult,
  renderLayersResult,
  boardResult,
  layerRenderContent,
  layerSvgs: {},
  boardTopSvg: stringifySvg(boardResult.top),
  boardBottomSvg: stringifySvg(boardResult.bottom),
  flattenedLayersById,
  viewBox,
  sourceUnits,
} satisfies GerberProject;

const visible = new Set(readResult.layers.map((layer) => layer.id));
const layerOpacities: Record<string, number> = {};

push("--- buildBoardScene (top, all layers visible) ---");
const useComposite = shouldUseCompositeBoard(readResult.layers, "top", visible, layerOpacities);
push(`shouldUseCompositeBoard(top): ${useComposite}`);
const topScene = buildBoardScene(project, "top", visible, layerOpacities);
push(`vectorLayers: ${topScene.layers.length}`);
push(`displaySvg: ${topScene.displaySvg ? topScene.displaySvg.length : 0} chars`);
if (topScene.layers.length > 0) {
  for (const vl of topScene.layers) {
    const bySource = vl.flattened.islands.reduce<Record<string, number>>((acc, island) => {
      acc[island.source] = (acc[island.source] ?? 0) + 1;
      return acc;
    }, {});
    push(
      `  vector ${vl.type ?? "?"} id=${vl.id.slice(0, 8)} islands=${vl.flattened.islands.length} strokeOnly=${vl.flattened.strokeOnly === true} sources=${JSON.stringify(bySource)}`,
    );
  }
} else {
  push("  (no vector layers — composite or SVG fallback)");
}
const composedLayersSvg = composeBoardSvg(project, "layers", visible, layerOpacities);
const composedTopPerLayer = composeBoardSvg(project, "top", visible, layerOpacities);
push(`composeBoardSvg(layers): ${composedLayersSvg.length} chars paths=${countSvgPaths(composedLayersSvg)}`);
push(`composeBoardSvg(top): ${composedTopPerLayer.length} chars paths=${countSvgPaths(composedTopPerLayer)}`);
push(`boardTopSvg: ${project.boardTopSvg.length} chars paths=${countSvgPaths(project.boardTopSvg)}`);
push(`displaySvg paths: ${topScene.displaySvg ? countSvgPaths(topScene.displaySvg) : 0}`);
push("");


const topCopper = readResult.layers.find((l) => l.type === "copper" && l.side === "top");
const topFlat = topCopper ? flattenedLayersById[topCopper.id] : undefined;

push("--- TopLayer plot tree totals ---");
if (topCopper) {
  const plotTree = plotResult.plotTreesById[topCopper.id];
  const parseTree = readResult.parseTreesById[topCopper.id];
  if (plotTree) {
    let pathTotal = 0;
    let shapeTotal = 0;
    let regionTotal = 0;
    for (const child of plotTree.children) {
      if (child.type === IMAGE_PATH) pathTotal += 1;
      else if (child.type === IMAGE_SHAPE) shapeTotal += 1;
      else if (child.type === IMAGE_REGION) regionTotal += 1;
    }
    push(
      `plot children: IMAGE_PATH=${pathTotal} IMAGE_SHAPE=${shapeTotal} IMAGE_REGION=${regionTotal} total=${plotTree.children.length}`,
    );
    push(`parseTree usesClear (LPC): ${parseTree ? parseTreeUsesClearPolarity(parseTree) : "?"}`);
  }
}

if (topCopper) {
  const plotTree = plotResult.plotTreesById[topCopper.id];
  const [vbX, vbY, vbW, vbH] = viewBox;
  const brRect = {
    minX: vbX + vbW * 0.65,
    minY: vbY + vbH * 0.65,
    maxX: vbX + vbW,
    maxY: vbY + vbH,
  };
  push("--- TopLayer plot tree: bottom-right pads area ---");
  push(
    `queryRect (viewBox coords): min=(${brRect.minX.toFixed(3)},${brRect.minY.toFixed(3)}) max=(${brRect.maxX.toFixed(3)},${brRect.maxY.toFixed(3)})`,
  );
  if (plotTree) {
    let shapeCount = 0;
    let pathCount = 0;
    let regionCount = 0;
    const samples: string[] = [];
    const boardArea = vbW * vbH;
    for (const child of plotTree.children) {
      const box = graphicBounds(child);
      if (!box || !intersectsRect(box, brRect)) continue;
      const area = (box.maxX - box.minX) * (box.maxY - box.minY);
      const skipSample = child.type === IMAGE_REGION && area > boardArea * 0.4;
      if (child.type === IMAGE_SHAPE) shapeCount += 1;
      else if (child.type === IMAGE_PATH) pathCount += 1;
      else if (child.type === IMAGE_REGION) regionCount += 1;
      if (!skipSample && samples.length < 15) {
        let detail = child.type;
        if (child.type === IMAGE_SHAPE) {
          const shapeType = child.shape.type;
          detail += ` shape=${shapeType}`;
          if (child.shape.type === RECTANGLE) {
            detail += ` rect=(${child.shape.x.toFixed(3)},${child.shape.y.toFixed(3)}) ${child.shape.xSize.toFixed(3)}x${child.shape.ySize.toFixed(3)}`;
          }
        } else if (child.type === IMAGE_PATH) {
          detail += ` width=${child.width.toFixed(4)} segments=${child.segments.length}`;
        }
        samples.push(
          `  ${detail} bbox=[${box.minX.toFixed(3)},${box.minY.toFixed(3)}]-[${box.maxX.toFixed(3)},${box.maxY.toFixed(3)}]`,
        );
      }
    }
    push(`graphics in BR: IMAGE_SHAPE=${shapeCount} IMAGE_PATH=${pathCount} IMAGE_REGION=${regionCount}`);
    push("IMAGE_SHAPE samples in BR (pads):");
    let shapeListed = 0;
    for (const child of plotTree.children) {
      if (child.type !== IMAGE_SHAPE) continue;
      const box = graphicBounds(child);
      if (!box || !intersectsRect(box, brRect)) continue;
      if (child.shape.type === RECTANGLE) {
        push(
          `  RECTANGLE (${child.shape.x.toFixed(3)},${child.shape.y.toFixed(3)}) ${child.shape.xSize.toFixed(3)}x${child.shape.ySize.toFixed(3)}`,
        );
      } else {
        push(`  shape=${child.shape.type}`);
      }
      shapeListed += 1;
      if (shapeListed >= 10) break;
    }
    push(...samples);
  }
  if (topFlat) {
    const brIslands = topFlat.islands.filter((island) => {
      const box = boundingBox(island.contours);
      return intersectsRect(box, brRect);
    });
    const brBySource = brIslands.reduce<Record<string, number>>((acc, island) => {
      acc[island.source] = (acc[island.source] ?? 0) + 1;
      return acc;
    }, {});
    push(`flattened islands in BR: ${brIslands.length} sources=${JSON.stringify(brBySource)}`);
    for (const island of brIslands.filter((i) => i.source === "pad").slice(0, 6)) {
      const box = boundingBox(island.contours);
      const w = box.maxX - box.minX;
      const h = box.maxY - box.minY;
      push(`  pad island ${w.toFixed(4)}x${h.toFixed(4)} at (${box.minX.toFixed(3)},${box.minY.toFixed(3)})`);
    }
    for (const island of brIslands.filter((i) => i.source === "trace").slice(0, 4)) {
      const box = boundingBox(island.contours);
      push(
        `  trace island bbox [${box.minX.toFixed(3)},${box.minY.toFixed(3)}]-[${box.maxX.toFixed(3)},${box.maxY.toFixed(3)}] contours=${island.contours.length}`,
      );
    }
  }
  const topRender = layerRenderContent[topCopper.id] ?? "";
  push(`TopLayer renderLen=${topRender.length} renderPaths=${countSvgPaths(topRender)}`);
}
push("");

push("--- Composite boardTopSvg vs per-layer vector flatten (top copper) ---");
if (topFlat) {
  const flatTrace = topFlat.islands.filter((i) => i.source === "trace").length;
  const flatPad = topFlat.islands.filter((i) => i.source === "pad").length;
  const flatPour = topFlat.islands.filter((i) => i.source === "pour").length;
  push(`flatten top copper: trace=${flatTrace} pad=${flatPad} pour=${flatPour} total=${topFlat.islands.length}`);
}
push(`tracespace boardTopSvg paths=${countSvgPaths(project.boardTopSvg)}`);
push(`per-layer compose (layers mode) paths=${countSvgPaths(composedLayersSvg)}`);
push(
  `viewer top mode: ${useComposite ? "boardTopSvg composite (vector layers empty)" : "canvas vector from flattened islands"}`,
);
push(
  `path delta boardTop vs per-layer compose: ${countSvgPaths(project.boardTopSvg) - countSvgPaths(composedLayersSvg)}`,
);

const out = path.join(process.cwd(), "colormusic-debug.txt");
fs.writeFileSync(out, lines.join("\n"));
console.log("wrote", out);

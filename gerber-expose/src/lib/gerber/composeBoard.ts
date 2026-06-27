import { stringifySvg } from "@tracespace/core";
import type { RenderLayersResult } from "@tracespace/core";
import type { Element } from "hast";

import { injectHatchIntoBoardSvg } from "../cam/hatchOverlay";
import { mmToPx } from "../viewer/displayScale";
import type { BoardViewMode } from "../viewer/viewMode";
import { layerColor } from "./layerColors";
import type { GerberProject, Layer } from "./types";
import { viewBoxToMm } from "./sourceUnits";

export function buildLayerRenderContent(
  renderLayersResult: RenderLayersResult,
): Record<string, string> {
  const content: Record<string, string> = {};

  for (const layer of renderLayersResult.layers) {
    const element = renderLayersResult.rendersById[layer.id];
    if (!element?.children?.length) {
      content[layer.id] = "";
      continue;
    }

    content[layer.id] = element.children
      .filter((child): child is Element => child.type === "element")
      .map((child) => stringifySvg(child))
      .join("\n");
  }

  return content;
}

export function buildLayerExportSvgs(
  renderLayersResult: RenderLayersResult,
): Record<string, string> {
  const svgs: Record<string, string> = {};

  for (const layer of renderLayersResult.layers) {
    const element = renderLayersResult.rendersById[layer.id];
    svgs[layer.id] = element ? stringifySvg(element) : "";
  }

  return svgs;
}

export function composeBoardSvg(
  project: GerberProject,
  viewMode: BoardViewMode,
  visibleLayerIds: Set<string>,
  layerOpacities: Record<string, number> = {},
  options?: { hatchOverlay?: string; hatchLayerId?: string },
): string {
  const { readResult } = project;
  const useComposite =
    viewMode !== "layers" &&
    isFullCompositeVisible(readResult.layers, visibleLayerIds) &&
    !hasCustomOpacity(readResult.layers, layerOpacities) &&
    !options?.hatchOverlay;

  if (useComposite) {
    const boardSvg = viewMode === "top" ? project.boardTopSvg : project.boardBottomSvg;
    return prepareDisplaySvg(boardSvg, project.viewBox, project.sourceUnits);
  }

  return composeVisibleLayers(project, viewMode, visibleLayerIds, layerOpacities, options);
}

function hasCustomOpacity(layers: Layer[], layerOpacities: Record<string, number>): boolean {
  return layers.some((layer) => (layerOpacities[layer.id] ?? 100) !== 100);
}

function isFullCompositeVisible(layers: Layer[], visibleLayerIds: Set<string>): boolean {
  return layers.every((layer) => visibleLayerIds.has(layer.id));
}

function composeVisibleLayers(
  project: GerberProject,
  viewMode: BoardViewMode,
  visibleLayerIds: Set<string>,
  layerOpacities: Record<string, number>,
  options?: { hatchOverlay?: string; hatchLayerId?: string },
): string {
  const { readResult, layerRenderContent, viewBox, sourceUnits } = project;
  const [, , widthMm, heightMm] = viewBoxToMm(viewBox, sourceUnits);

  const visibleLayers = readResult.layers.filter((layer) =>
    isLayerVisible(layer, viewMode, visibleLayerIds),
  );

  const layerGroups = visibleLayers
    .map((layer) => {
      const content = layerRenderContent[layer.id];
      if (!content) {
        return "";
      }

      const color = layerColor(layer);
      const style = layerStyle(layer);
      const opacity = (layerOpacities[layer.id] ?? 100) / 100;

      return `<g color="${color}" opacity="${opacity}" ${style}>${content}</g>`;
    })
    .filter(Boolean)
    .join("\n");

  if (!layerGroups) {
    return "";
  }

  const widthPx = mmToPx(widthMm);
  const heightPx = mmToPx(heightMm);
  const body =
    viewMode === "bottom"
      ? `<g transform="${bottomViewMirrorTransform(viewBox)}">${layerGroups}</g>`
      : layerGroups;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox.join(" ")}" width="${widthPx}" height="${heightPx}" stroke-linecap="round" stroke-linejoin="round" fill-rule="evenodd" shape-rendering="geometricPrecision">
  ${body}
</svg>`;

  return options?.hatchOverlay ? injectHatchIntoBoardSvg(svg, options.hatchOverlay) : svg;
}

/** Same mirror as tracespace renderBoard bottom (`translate(w,0) scale(-1,1)` when viewBox.x = 0). */
function bottomViewMirrorTransform(viewBox: [number, number, number, number]): string {
  const [vbX, , vbW] = viewBox;
  return `translate(${vbX + vbW},0) scale(-1,1) translate(${-vbX},0)`;
}

function layerStyle(layer: Layer): string {
  switch (layer.type) {
    case "outline":
      return 'fill="none" stroke="currentColor"';
    case "drill":
      return 'fill="currentColor" stroke="none" stroke-width="0"';
    default:
      return 'fill="currentColor" stroke="currentColor" stroke-width="0"';
  }
}

function isLayerVisible(layer: Layer, viewMode: BoardViewMode, visibleLayerIds: Set<string>): boolean {
  if (!visibleLayerIds.has(layer.id)) {
    return false;
  }
  if (viewMode === "layers") {
    return true;
  }
  if (layer.type === "drill" || layer.type === "outline") {
    return true;
  }
  if (viewMode === "top") {
    return layer.side === "top" || layer.side === "all" || layer.side === null;
  }
  return layer.side === "bottom" || layer.side === "all" || layer.side === null;
}

function prepareDisplaySvg(
  svg: string,
  viewBox: [number, number, number, number],
  sourceUnits: GerberProject["sourceUnits"],
): string {
  const [, , widthMm, heightMm] = viewBoxToMm(viewBox, sourceUnits);
  const widthPx = mmToPx(widthMm);
  const heightPx = mmToPx(heightMm);

  return svg.replace(/<svg([^>]*?)>/, (_match, attrs: string) => {
    const cleaned = attrs
      .replace(/\swidth="[^"]*"/g, "")
      .replace(/\sheight="[^"]*"/g, "");
    return `<svg${cleaned} width="${widthPx}" height="${heightPx}">`;
  });
}

export function boardDimensions(
  viewBox: [number, number, number, number],
  sourceUnits: GerberProject["sourceUnits"],
): { width: number; height: number } {
  const [, , widthMm, heightMm] = viewBoxToMm(viewBox, sourceUnits);
  return { width: widthMm, height: heightMm };
}

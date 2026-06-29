import { stringifySvg } from "@tracespace/core";
import type { RenderLayersResult } from "@tracespace/core";
import type { Element } from "hast";

import type { BoardViewMode } from "../viewer/viewMode";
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

export function isLayerVisibleForView(
  layer: Layer,
  viewMode: BoardViewMode,
  visibleLayerIds: Set<string>,
): boolean {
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

export function boardDimensions(
  viewBox: [number, number, number, number],
  sourceUnits: GerberProject["sourceUnits"],
): { width: number; height: number } {
  const [, , widthMm, heightMm] = viewBoxToMm(viewBox, sourceUnits);
  return { width: widthMm, height: heightMm };
}

import type { PlotResult } from "@tracespace/core";

import type { BoardViewMode } from "../viewer/viewMode";
import type { TranslateFn } from "../../i18n/types";
import { extractDrillHits } from "../cam/drillExtract";
import type { Layer } from "./types";

/** Layers that can be hatched and sent to the laser (same CAM pipeline). */
export const EXPOSABLE_LAYER_TYPES = new Set([
  "copper",
  "soldermask",
  "silkscreen",
  "solderpaste",
]);

export function isExposableLayer(layer: Layer): boolean {
  return EXPOSABLE_LAYER_TYPES.has(layer.type ?? "");
}

export function isDrillLayer(layer: Layer): boolean {
  return layer.type === "drill";
}

/** True when the drill plot has at least one round hole or G85 slot. */
export function drillLayerHasHits(plotResult: PlotResult, layerId: string): boolean {
  const tree = plotResult.plotTreesById[layerId];
  return tree != null && extractDrillHits(tree).length > 0;
}

export function isOutlineLayer(layer: Layer): boolean {
  return layer.type === "outline";
}

/** Layers available in the G-code / exposure panel selector. */
export function isGcodeLayer(layer: Layer): boolean {
  return isExposableLayer(layer) || isDrillLayer(layer) || isOutlineLayer(layer);
}

export function outlineLayers(layers: Layer[]): Layer[] {
  return layers.filter(isOutlineLayer);
}

/** Drill + outline layers for the unified mill operation. Skips empty Via-style drills. */
export function millLayers(layers: Layer[], plotResult?: PlotResult): Layer[] {
  const drills = layers.filter(isDrillLayer);
  const outlines = layers.filter(isOutlineLayer);
  const usableDrills =
    plotResult != null
      ? drills.filter((layer) => drillLayerHasHits(plotResult, layer.id))
      : drills;
  // If every drill file is empty, keep them listed so the user still sees the error context.
  const drillOptions = usableDrills.length > 0 ? usableDrills : drills;
  return [...drillOptions, ...outlines];
}

export function exposableLayers(layers: Layer[]): Layer[] {
  return layers.filter(isExposableLayer);
}

export function gcodeLayers(layers: Layer[]): Layer[] {
  return layers.filter(isGcodeLayer);
}

export function pickDefaultGcodeLayer(layers: Layer[]): string | null {
  const copper = layers.find((layer) => layer.type === "copper");
  if (copper) {
    return copper.id;
  }
  const drill = layers.find((layer) => layer.type === "drill");
  if (drill) {
    return drill.id;
  }
  return gcodeLayers(layers)[0]?.id ?? null;
}

export function viewModeForLayerSide(layer: Layer): BoardViewMode | null {
  if (layer.side === "top") {
    return "top";
  }
  if (layer.side === "bottom") {
    return "bottom";
  }
  return null;
}

/** Pick initial board view from layers — prefer explicit side on exposure/default layer. */
export function inferInitialViewMode(layers: Layer[], preferredLayerId?: string | null): BoardViewMode {
  const preferred = preferredLayerId
    ? layers.find((layer) => layer.id === preferredLayerId)
    : undefined;
  if (preferred) {
    const view = viewModeForLayerSide(preferred);
    if (view) {
      return view;
    }
  }

  for (const layer of exposableLayers(layers)) {
    const view = viewModeForLayerSide(layer);
    if (view) {
      return view;
    }
  }

  const bottomCopper = layers.some((layer) => layer.type === "copper" && layer.side === "bottom");
  const topCopper = layers.some((layer) => layer.type === "copper" && layer.side === "top");
  if (bottomCopper && !topCopper) {
    return "bottom";
  }

  return "top";
}

export function pickExposureLayerForView(
  layers: Layer[],
  viewMode: BoardViewMode,
): string | null {
  const copperLayers = layers.filter((layer) => layer.type === "copper");
  if (copperLayers.length === 0) {
    const fallback = exposableLayers(layers)[0];
    return fallback?.id ?? null;
  }

  if (viewMode === "bottom") {
    return copperLayers.find((layer) => layer.side === "bottom")?.id ?? copperLayers[0].id;
  }

  return copperLayers.find((layer) => layer.side === "top")?.id ?? copperLayers[0].id;
}

/** When switching top/bottom, keep the same layer type (e.g. GTS → GBS). */
export function pickExposureLayerForViewChange(
  layers: Layer[],
  currentExposureLayerId: string | null,
  viewMode: BoardViewMode,
): string | null {
  if (viewMode === "layers") {
    return currentExposureLayerId ?? pickExposureLayerForView(layers, "top");
  }

  const current = layers.find((layer) => layer.id === currentExposureLayerId);
  if (current && isExposableLayer(current)) {
    const matchingSide = layers.find(
      (layer) =>
        layer.type === current.type &&
        (layer.side === viewMode || layer.side === "all" || layer.side === null),
    );
    if (matchingSide) {
      return matchingSide.id;
    }
  }

  return pickExposureLayerForView(layers, viewMode);
}

export function exposureLayerMatchesView(
  layers: Layer[],
  exposureLayerId: string | null,
  viewMode: BoardViewMode,
): boolean {
  if (!exposureLayerId || viewMode === "layers") {
    return true;
  }

  const layer = layers.find((item) => item.id === exposureLayerId);
  if (!layer || !isGcodeLayer(layer)) {
    return false;
  }

  if (isDrillLayer(layer)) {
    return true;
  }

  if (layer.side === "all" || layer.side === null) {
    return true;
  }

  return layer.side === viewMode;
}

const STACK_LAYER_TYPES = new Set([
  "copper",
  "soldermask",
  "silkscreen",
  "solderpaste",
]);

export function boardLayerIdsForHatchPreview(
  layers: Layer[],
  visibleLayerIds: Set<string>,
  exposureLayerId: string,
  viewMode: BoardViewMode,
): Set<string> {
  const preview = new Set<string>([exposureLayerId]);

  for (const layer of layers) {
    if (layer.id === exposureLayerId) {
      continue;
    }

    if (STACK_LAYER_TYPES.has(layer.type ?? "")) {
      if (layer.type === "copper" && viewMode === "layers") {
        preview.add(layer.id);
      }
      continue;
    }

    if (!visibleLayerIds.has(layer.id)) {
      continue;
    }

    if (layer.type === "outline" || layer.type === "drill") {
      preview.add(layer.id);
    }
  }

  return preview;
}

export function exposureLayerLabel(layer: Layer, t: TranslateFn): string {
  const type = t(`layerType.${layer.type ?? "unknown"}`);
  const side =
    layer.side === "top"
      ? t("layer.sideTop")
      : layer.side === "bottom"
        ? t("layer.sideBottom")
        : "";
  return `${type}${side} — ${layer.filename}`;
}

/** Default download name for G-code exported from a layer (e.g. `board.GTL` → `board.nc`). */
export function gcodeFilenameForLayer(layer: Layer): string {
  const base = layer.filename.replace(/\.[^.]+$/, "") || layer.filename;
  return `${base}.nc`;
}

import type { TranslateFn } from "../../i18n/types";
import type { Layer } from "./types";

const TYPE_COLORS: Record<string, string> = {
  outline: "#f5c842",
  silkscreen: "#ffffff",
  soldermask: "#66bb6a",
  solderpaste: "#fdd835",
  drill: "#ab47bc",
  drawing: "#78909c",
  unknown: "#90a4ae",
};

export function layerColor(layer: Layer): string {
  if (layer.type === "copper") {
    return layer.side === "bottom" ? "#42a5f5" : "#26c6da";
  }
  if (layer.type === "drill") {
    return layer.filename.toLowerCase().includes("npth") ? "#ff7043" : "#ab47bc";
  }
  return TYPE_COLORS[layer.type ?? "unknown"] ?? TYPE_COLORS.unknown;
}

/** Resolve display color: custom override if set, otherwise the default type color. */
export function resolveLayerColor(layer: Layer, overrides: Record<string, string> = {}): string {
  return pickCustomLayerColor(layer.id, overrides) ?? layerColor(layer);
}

/** Valid user color override for a layer, or null when using the type default. */
export function pickCustomLayerColor(
  layerId: string,
  overrides: Record<string, string> = {},
): string | null {
  const custom = overrides[layerId];
  if (typeof custom === "string" && /^#[0-9a-fA-F]{6}$/.test(custom)) {
    return custom.toLowerCase();
  }
  return null;
}

const KNOWN_LAYER_TYPES = new Set([
  "outline",
  "copper",
  "silkscreen",
  "soldermask",
  "solderpaste",
  "drill",
  "drawing",
]);

export function layerTypeLabel(type: string | null, t: TranslateFn): string {
  const key = type && KNOWN_LAYER_TYPES.has(type) ? type : "unknown";
  return t(`layerType.${key}`);
}

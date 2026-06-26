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

export function layerTypeLabel(type: string | null): string {
  const labels: Record<string, string> = {
    outline: "outline",
    copper: "copper",
    silkscreen: "silkscreen",
    soldermask: "soldermask",
    solderpaste: "solderpaste",
    drill: "drill",
    drawing: "drawing",
  };
  return labels[type ?? ""] ?? "unknown";
}

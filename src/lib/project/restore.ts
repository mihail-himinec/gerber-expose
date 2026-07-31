import type { Layer } from "../gerber/types";
import { isDrillLayer, isOutlineLayer, millLayers } from "../gerber/exposureLayer";
import { DEFAULT_EXPOSURE_SETTINGS } from "../cam/defaultSettings";
import type {
  LaserProjectV1,
  OperationSessionState,
  RestoredSessionUi,
  SavedOperationKind,
  SavedOperationState,
} from "./types";
import { DEFAULT_GRID_STYLE } from "../viewer/gridStyle";

function pickExistingLayerId(layerIds: Set<string>, preferred: string | null): string | null {
  if (preferred && layerIds.has(preferred)) {
    return preferred;
  }
  return layerIds.values().next().value ?? null;
}

function firstLayerIdMatching(layers: Layer[], predicate: (l: Layer) => boolean): string | null {
  return layers.find(predicate)?.id ?? null;
}

function coerceActiveOperation(
  raw: string | undefined,
): SavedOperationKind {
  if (raw === "mill" || raw === "drill" || raw === "outline") {
    return "mill";
  }
  return "exposure";
}

function pickMillSavedState(
  operations: LaserProjectV1["operations"],
  activeRaw: string | undefined,
): SavedOperationState | undefined {
  if (!operations) {
    return undefined;
  }
  if (activeRaw === "outline" && operations.outline) {
    return operations.outline;
  }
  if (activeRaw === "drill" && operations.drill) {
    return operations.drill;
  }
  if (operations.mill) {
    return operations.mill;
  }
  // Prefer whichever legacy op has a layer / gcode.
  const drill = operations.drill;
  const outline = operations.outline;
  if (drill?.layerId || drill?.gcode) {
    return drill;
  }
  if (outline?.layerId || outline?.gcode) {
    return outline;
  }
  return drill ?? outline;
}

function buildOperationState(
  saved: SavedOperationState | undefined,
  layers: Layer[],
  layerIds: Set<string>,
  op: SavedOperationKind,
): OperationSessionState {
  const preferredLayer =
    saved?.layerId ??
    (op === "mill"
      ? millLayers(layers)[0]?.id ?? null
      : firstLayerIdMatching(layers, (l) => !isDrillLayer(l) && !isOutlineLayer(l)));

  return {
    settings: {
      ...DEFAULT_EXPOSURE_SETTINGS,
      ...(saved?.settings ?? {}),
    },
    layerId: pickExistingLayerId(layerIds, preferredLayer ?? null),
    showHatch: saved?.showHatch ?? false,
    job: saved?.gcode?.job ?? null,
    engraveLineCount: saved?.gcode?.engraveLineCount ?? 0,
    chainCount: saved?.gcode?.chainCount ?? 0,
    ringCount: saved?.gcode?.ringCount ?? 0,
    // Chains are omitted on save; OperationWorkspace rebuilds them lazily (no G-code).
    displayChains: saved?.gcode?.displayChains ?? [],
    geometryFingerprint: saved?.gcode?.geometryFingerprint ?? null,
  };
}

export function restoredSessionFromProject(
  project: LaserProjectV1,
  layers: Layer[],
): RestoredSessionUi {
  const layerIds = new Set(layers.map((layer) => layer.id));
  const visibleLayerIds = new Set(
    project.ui.visibleLayerIds.filter((id) => layerIds.has(id)),
  );

  if (visibleLayerIds.size === 0) {
    for (const layer of layers) {
      visibleLayerIds.add(layer.id);
    }
  }

  const layerOpacities: Record<string, number> = {};
  for (const [layerId, opacity] of Object.entries(project.ui.layerOpacities)) {
    if (layerIds.has(layerId)) {
      layerOpacities[layerId] = opacity;
    }
  }

  const layerColors: Record<string, string> = {};
  for (const [layerId, color] of Object.entries(project.ui.layerColors ?? {})) {
    if (layerIds.has(layerId) && typeof color === "string" && /^#[0-9a-fA-F]{6}$/.test(color)) {
      layerColors[layerId] = color.toLowerCase();
    }
  }

  // Legacy single-op files: fold the top-level exposure/gcode into the exposure op.
  const legacyExposure: SavedOperationState = {
    settings: project.exposure,
    layerId: project.ui.exposureLayerId,
    showHatch: project.ui.showHatch,
    gcode: project.gcode,
  };

  const savedExposure = project.operations?.exposure ?? legacyExposure;
  const savedMill = pickMillSavedState(project.operations, project.ui.activeOperation);

  return {
    viewMode: project.ui.viewMode,
    visibleLayerIds,
    selectedLayerId: pickExistingLayerId(layerIds, project.ui.selectedLayerId),
    layerOpacities,
    layerColors,
    displayUnit: project.ui.displayUnit,
    gridStep: project.ui.gridStep,
    gridStyle: project.ui.gridStyle ?? DEFAULT_GRID_STYLE,
    flipHorizontal: project.ui.flipHorizontal,
    viewerTool: project.ui.viewerTool ?? "pan",
    activeOperation: coerceActiveOperation(project.ui.activeOperation),
    operations: {
      exposure: buildOperationState(savedExposure, layers, layerIds, "exposure"),
      mill: buildOperationState(savedMill, layers, layerIds, "mill"),
    },
  };
}

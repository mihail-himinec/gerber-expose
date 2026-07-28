import type { GerberProject, Layer } from "../gerber/types";
import { isDrillLayer, isOutlineLayer, millLayers } from "../gerber/exposureLayer";
import { detectSourceUnits } from "../gerber/sourceUnits";
import { planExposureFromLayer } from "../cam/exposure";
import { planDrillFromLayer } from "../cam/drill";
import { planOutlineFromLayer } from "../cam/outline";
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

/** Rebuild hatch preview paths for an operation when they were omitted on save. */
function augmentOperation(
  loaded: GerberProject,
  op: OperationSessionState,
  kind: SavedOperationKind,
): OperationSessionState {
  if (op.displayChains.length > 0 || !op.layerId) {
    return op;
  }

  try {
    const sourceUnits = detectSourceUnits(
      loaded.plotResult,
      loaded.readResult,
      loaded.viewBox,
    );
    const layer = loaded.readResult.layers.find((item) => item.id === op.layerId);
    if (!layer) {
      return op;
    }

    const plan =
      kind === "mill" && isOutlineLayer(layer)
        ? planOutlineFromLayer(
            loaded.plotResult,
            op.layerId,
            loaded.readResult.layers,
            sourceUnits,
            op.settings,
          )
        : kind === "mill" || isDrillLayer(layer)
          ? planDrillFromLayer(
              loaded.plotResult,
              op.layerId,
              loaded.readResult.layers,
              sourceUnits,
              op.settings,
            )
          : planExposureFromLayer(
            loaded.plotResult,
            loaded.renderLayersResult,
            op.layerId,
            loaded.viewBox,
            sourceUnits,
            op.settings,
            loaded.readResult.layers,
            loaded.readResult,
          );

    return {
      ...op,
      displayChains: plan.displayChains,
      engraveLineCount: op.engraveLineCount || plan.engraveLineCount,
      chainCount: op.chainCount || plan.job.chainCount,
      ringCount: op.ringCount || plan.debug.ringCount,
      job: op.job ?? plan.job,
    };
  } catch {
    return op;
  }
}

export function augmentRestoredSessionWithCamPreview(
  loaded: GerberProject,
  session: RestoredSessionUi,
): RestoredSessionUi {
  return {
    ...session,
    operations: {
      exposure: augmentOperation(loaded, session.operations.exposure, "exposure"),
      mill: augmentOperation(loaded, session.operations.mill, "mill"),
    },
  };
}

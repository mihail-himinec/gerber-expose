import type { GerberProject, Layer } from "../gerber/types";
import { isDrillLayer, isOutlineLayer } from "../gerber/exposureLayer";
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

function buildOperationState(
  saved: SavedOperationState | undefined,
  layers: Layer[],
  layerIds: Set<string>,
  op: SavedOperationKind,
): OperationSessionState {
  const preferredLayer =
    saved?.layerId ??
    (op === "drill"
      ? firstLayerIdMatching(layers, isDrillLayer)
      : op === "outline"
        ? firstLayerIdMatching(layers, isOutlineLayer)
        : firstLayerIdMatching(layers, (l) => !isDrillLayer(l) && !isOutlineLayer(l)));

  return {
    settings: saved?.settings ?? DEFAULT_EXPOSURE_SETTINGS,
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

  // Legacy single-op files: fold the top-level exposure/gcode into the exposure op.
  const legacyExposure: SavedOperationState = {
    settings: project.exposure,
    layerId: project.ui.exposureLayerId,
    showHatch: project.ui.showHatch,
    gcode: project.gcode,
  };

  const savedExposure = project.operations?.exposure ?? legacyExposure;
  const savedDrill = project.operations?.drill;
  const savedOutline = project.operations?.outline;

  return {
    viewMode: project.ui.viewMode,
    visibleLayerIds,
    selectedLayerId: pickExistingLayerId(layerIds, project.ui.selectedLayerId),
    layerOpacities,
    displayUnit: project.ui.displayUnit,
    gridStep: project.ui.gridStep,
    gridStyle: project.ui.gridStyle ?? DEFAULT_GRID_STYLE,
    flipHorizontal: project.ui.flipHorizontal,
    viewerTool: project.ui.viewerTool ?? "pan",
    activeOperation: project.ui.activeOperation ?? "exposure",
    operations: {
      exposure: buildOperationState(savedExposure, layers, layerIds, "exposure"),
      drill: buildOperationState(savedDrill, layers, layerIds, "drill"),
      outline: buildOperationState(savedOutline, layers, layerIds, "outline"),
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
      kind === "outline" || isOutlineLayer(layer)
        ? planOutlineFromLayer(
            loaded.plotResult,
            op.layerId,
            loaded.readResult.layers,
            sourceUnits,
            op.settings,
          )
        : kind === "drill" || isDrillLayer(layer)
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
      drill: augmentOperation(loaded, session.operations.drill, "drill"),
      outline: augmentOperation(loaded, session.operations.outline, "outline"),
    },
  };
}

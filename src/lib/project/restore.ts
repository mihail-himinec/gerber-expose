import type { GerberProject, Layer } from "../gerber/types";
import { detectSourceUnits } from "../gerber/sourceUnits";
import { planExposureFromLayer } from "../cam/exposure";
import type { LaserProjectV1, RestoredSessionUi } from "./types";
import { DEFAULT_GRID_STYLE } from "../viewer/gridStyle";

function pickExistingLayerId(layerIds: Set<string>, preferred: string | null): string | null {
  if (preferred && layerIds.has(preferred)) {
    return preferred;
  }
  return layerIds.values().next().value ?? null;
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

  return {
    viewMode: project.ui.viewMode,
    visibleLayerIds,
    selectedLayerId: pickExistingLayerId(layerIds, project.ui.selectedLayerId),
    layerOpacities,
    exposureLayerId: pickExistingLayerId(layerIds, project.ui.exposureLayerId),
    displayUnit: project.ui.displayUnit,
    gridStep: project.ui.gridStep,
    gridStyle: project.ui.gridStyle ?? DEFAULT_GRID_STYLE,
    flipHorizontal: project.ui.flipHorizontal,
    showHatch: project.ui.showHatch,
    viewerTool: project.ui.viewerTool ?? "pan",
    settings: project.exposure,
    job: project.gcode?.job ?? null,
    engraveLineCount: project.gcode?.engraveLineCount ?? 0,
    chainCount: project.gcode?.chainCount ?? 0,
    ringCount: project.gcode?.ringCount ?? 0,
    displayChains: project.gcode?.displayChains ?? [],
    geometryFingerprint: project.gcode?.geometryFingerprint ?? null,
  };
}

/** Rebuild hatch preview paths when they were omitted from the saved project. */
export function augmentRestoredSessionWithCamPreview(
  loaded: GerberProject,
  session: RestoredSessionUi,
): RestoredSessionUi {
  if (session.displayChains.length > 0 || !session.exposureLayerId) {
    return session;
  }

  try {
    const sourceUnits = detectSourceUnits(
      loaded.plotResult,
      loaded.readResult,
      loaded.viewBox,
    );
    const plan = planExposureFromLayer(
      loaded.plotResult,
      loaded.renderLayersResult,
      session.exposureLayerId,
      loaded.viewBox,
      sourceUnits,
      session.settings,
      loaded.readResult.layers,
      loaded.readResult,
    );

    return {
      ...session,
      displayChains: plan.displayChains,
      engraveLineCount: session.engraveLineCount || plan.engraveLineCount,
      chainCount: session.chainCount || plan.job.chainCount,
      ringCount: session.ringCount || plan.debug.ringCount,
      job: session.job ?? plan.job,
    };
  } catch {
    return session;
  }
}

import { useCallback, useState } from "react";

import type { ViewerTool } from "../components/ViewerToolsIsland";
import { isGcodeLayer, viewModeForLayerSide } from "../lib/gerber/exposureLayer";
import type { GerberProject } from "../lib/gerber/types";
import type { OperationKind } from "../lib/machine";
import { DEFAULT_GRID_STYLE, type GridStyle } from "../lib/viewer/gridStyle";
import {
  defaultGridStep,
  fromMm,
  GRID_STEP_OPTIONS,
  toMm,
  type DisplayUnit,
} from "../lib/viewer/units";
import type { BoardViewMode } from "../lib/viewer/viewMode";

export type LayerViewDeps = {
  project: GerberProject | null;
  setActiveOp: (op: OperationKind) => void;
};

export function useLayerViewState({ project, setActiveOp }: LayerViewDeps) {
  const [visibleLayerIds, setVisibleLayerIds] = useState<Set<string>>(new Set());
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [layerOpacities, setLayerOpacities] = useState<Record<string, number>>({});
  const [layerColors, setLayerColors] = useState<Record<string, string>>({});

  const [viewMode, setViewMode] = useState<BoardViewMode>("top");
  const [displayUnit, setDisplayUnit] = useState<DisplayUnit>("mm");
  const [gridStep, setGridStep] = useState(defaultGridStep("mm"));
  const [gridStyle, setGridStyle] = useState<GridStyle>(DEFAULT_GRID_STYLE);
  const [viewerCursor, setViewerCursor] = useState<{ x: number; y: number } | null>(null);
  const [viewerZoom, setViewerZoom] = useState(100);
  const [viewerTool, setViewerTool] = useState<ViewerTool>("pan");
  const [flipHorizontal, setFlipHorizontal] = useState(false);

  const handleViewerStatus = useCallback(
    (status: { cursor: { x: number; y: number } | null; zoom: number }) => {
      setViewerCursor(status.cursor);
      setViewerZoom(status.zoom);
    },
    [],
  );

  function toggleLayerVisibility(layerId: string) {
    setVisibleLayerIds((prev) => {
      const next = new Set(prev);
      if (next.has(layerId)) {
        next.delete(layerId);
      } else {
        next.add(layerId);
      }
      return next;
    });
  }

  function showAllLayers() {
    if (!project) {
      return;
    }
    setVisibleLayerIds(new Set(project.readResult.layers.map((layer) => layer.id)));
  }

  function hideAllLayers() {
    setVisibleLayerIds(new Set());
  }

  function selectLayer(layerId: string) {
    setSelectedLayerId(layerId);
    const layer = project?.readResult.layers.find((item) => item.id === layerId);
    if (!layer) {
      return;
    }

    const nextView = viewModeForLayerSide(layer);
    if (nextView) {
      setViewMode(nextView);
    }

    if (isGcodeLayer(layer)) {
      if (layer.type === "outline" || layer.type === "drill") {
        setActiveOp("mill");
      } else {
        setActiveOp("exposure");
      }
    }
  }

  function setLayerOpacity(layerId: string, opacity: number) {
    setLayerOpacities((prev) => ({ ...prev, [layerId]: opacity }));
  }

  function setLayerColor(layerId: string, color: string) {
    setLayerColors((prev) => ({ ...prev, [layerId]: color.toLowerCase() }));
  }

  function resetLayerColor(layerId: string) {
    setLayerColors((prev) => {
      if (!(layerId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[layerId];
      return next;
    });
  }

  function handleUnitChange(unit: DisplayUnit) {
    if (unit === displayUnit) {
      return;
    }
    const stepMm = toMm(gridStep, displayUnit);
    setDisplayUnit(unit);
    const nextStep = fromMm(stepMm, unit);
    const options = GRID_STEP_OPTIONS[unit];
    const closest = options.reduce((best, option) =>
      Math.abs(option - nextStep) < Math.abs(best - nextStep) ? option : best,
    );
    setGridStep(closest);
  }

  return {
    visibleLayerIds,
    setVisibleLayerIds,
    selectedLayerId,
    setSelectedLayerId,
    layerOpacities,
    setLayerOpacities,
    layerColors,
    setLayerColors,
    viewMode,
    setViewMode,
    displayUnit,
    setDisplayUnit,
    gridStep,
    setGridStep,
    gridStyle,
    setGridStyle,
    viewerCursor,
    viewerZoom,
    viewerTool,
    setViewerTool,
    flipHorizontal,
    setFlipHorizontal,
    handleViewerStatus,
    toggleLayerVisibility,
    showAllLayers,
    hideAllLayers,
    selectLayer,
    setLayerOpacity,
    setLayerColor,
    resetLayerColor,
    handleUnitChange,
  };
}

export type LayerViewState = ReturnType<typeof useLayerViewState>;

import { useShallow } from "zustand/react/shallow";

import { useAppStore } from "./store";

export function useLayerViewState() {
  return useAppStore(
    useShallow((s) => ({
      visibleLayerIds: s.visibleLayerIds,
      selectedLayerId: s.selectedLayerId,
      layerOpacities: s.layerOpacities,
      layerColors: s.layerColors,
      viewMode: s.viewMode,
      setViewMode: s.setViewMode,
      displayUnit: s.displayUnit,
      gridStep: s.gridStep,
      setGridStep: s.setGridStep,
      gridStyle: s.gridStyle,
      setGridStyle: s.setGridStyle,
      viewerCursor: s.viewerCursor,
      viewerZoom: s.viewerZoom,
      viewerTool: s.viewerTool,
      setViewerTool: s.setViewerTool,
      viewerMeasureMm: s.viewerMeasureMm,
      viewerMeasureAngleDeg: s.viewerMeasureAngleDeg,
      flipHorizontal: s.flipHorizontal,
      setFlipHorizontal: s.setFlipHorizontal,
      handleViewerStatus: s.setViewerStatus,
      toggleLayerVisibility: s.toggleLayerVisibility,
      showAllLayers: s.showAllLayers,
      hideAllLayers: s.hideAllLayers,
      selectLayer: s.selectLayer,
      setLayerOpacity: s.setLayerOpacity,
      setLayerColor: s.setLayerColor,
      resetLayerColor: s.resetLayerColor,
      handleUnitChange: s.changeDisplayUnit,
    })),
  );
}

export type LayerViewState = ReturnType<typeof useLayerViewState>;

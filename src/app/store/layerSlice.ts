import type { ViewerTool } from "../../components/ViewerToolsIsland";
import { isGcodeLayer, viewModeForLayerSide } from "../../lib/gerber/exposureLayer";
import { DEFAULT_GRID_STYLE, type GridStyle } from "../../lib/viewer/gridStyle";
import {
  defaultGridStep,
  fromMm,
  GRID_STEP_OPTIONS,
  toMm,
  type DisplayUnit,
} from "../../lib/viewer/units";
import type { BoardViewMode } from "../../lib/viewer/viewMode";
import { resolveUpdater, type AppSliceCreator, type Updater } from "./types";

export type ViewerCursor = { x: number; y: number } | null;

export type LayerSlice = {
  visibleLayerIds: Set<string>;
  selectedLayerId: string | null;
  layerOpacities: Record<string, number>;
  layerColors: Record<string, string>;
  viewMode: BoardViewMode;
  displayUnit: DisplayUnit;
  gridStep: number;
  gridStyle: GridStyle;
  viewerCursor: ViewerCursor;
  viewerZoom: number;
  viewerMeasureMm: number | null;
  viewerMeasureAngleDeg: number | null;
  viewerTool: ViewerTool;
  flipHorizontal: boolean;

  setVisibleLayerIds: (ids: Updater<Set<string>>) => void;
  setSelectedLayerId: (id: string | null) => void;
  setLayerOpacities: (opacities: Updater<Record<string, number>>) => void;
  setLayerColors: (colors: Updater<Record<string, string>>) => void;
  setViewMode: (mode: BoardViewMode) => void;
  setDisplayUnit: (unit: DisplayUnit) => void;
  setGridStep: (step: number) => void;
  setGridStyle: (style: GridStyle) => void;
  setViewerTool: (tool: ViewerTool) => void;
  setFlipHorizontal: (flip: boolean) => void;
  setViewerStatus: (status: {
    cursor: ViewerCursor;
    zoom: number;
    measureMm?: number | null;
    measureAngleDeg?: number | null;
  }) => void;

  toggleLayerVisibility: (layerId: string) => void;
  showAllLayers: () => void;
  hideAllLayers: () => void;
  /** Select a layer and follow it with the matching board side / operation. */
  selectLayer: (layerId: string) => void;
  setLayerOpacity: (layerId: string, opacity: number) => void;
  setLayerColor: (layerId: string, color: string) => void;
  resetLayerColor: (layerId: string) => void;
  /** Switch display unit, snapping the grid step to the closest option in the new unit. */
  changeDisplayUnit: (unit: DisplayUnit) => void;
};

export const createLayerSlice: AppSliceCreator<LayerSlice> = (set, get) => ({
  visibleLayerIds: new Set(),
  selectedLayerId: null,
  layerOpacities: {},
  layerColors: {},
  viewMode: "top",
  displayUnit: "mm",
  gridStep: defaultGridStep("mm"),
  gridStyle: DEFAULT_GRID_STYLE,
  viewerCursor: null,
  viewerZoom: 100,
  viewerMeasureMm: null,
  viewerMeasureAngleDeg: null,
  viewerTool: "pan",
  flipHorizontal: false,

  setVisibleLayerIds: (next) =>
    set((state) => ({ visibleLayerIds: resolveUpdater(next, state.visibleLayerIds) })),
  setSelectedLayerId: (selectedLayerId) => set({ selectedLayerId }),
  setLayerOpacities: (next) =>
    set((state) => ({ layerOpacities: resolveUpdater(next, state.layerOpacities) })),
  setLayerColors: (next) =>
    set((state) => ({ layerColors: resolveUpdater(next, state.layerColors) })),
  setViewMode: (viewMode) => set({ viewMode }),
  setDisplayUnit: (displayUnit) => set({ displayUnit }),
  setGridStep: (gridStep) => set({ gridStep }),
  setGridStyle: (gridStyle) => set({ gridStyle }),
  setViewerTool: (viewerTool) => set({ viewerTool }),
  setFlipHorizontal: (flipHorizontal) => set({ flipHorizontal }),
  setViewerStatus: ({ cursor, zoom, measureMm, measureAngleDeg }) =>
    set((state) => ({
      viewerCursor: cursor,
      viewerZoom: zoom,
      viewerMeasureMm: measureMm === undefined ? state.viewerMeasureMm : measureMm,
      viewerMeasureAngleDeg:
        measureAngleDeg === undefined ? state.viewerMeasureAngleDeg : measureAngleDeg,
    })),

  toggleLayerVisibility: (layerId) =>
    set((state) => {
      const next = new Set(state.visibleLayerIds);
      if (next.has(layerId)) {
        next.delete(layerId);
      } else {
        next.add(layerId);
      }
      return { visibleLayerIds: next };
    }),

  showAllLayers: () => {
    const { project } = get();
    if (!project) {
      return;
    }
    set({ visibleLayerIds: new Set(project.readResult.layers.map((layer) => layer.id)) });
  },

  hideAllLayers: () => set({ visibleLayerIds: new Set() }),

  selectLayer: (layerId) => {
    set({ selectedLayerId: layerId });
    const layer = get().project?.readResult.layers.find((item) => item.id === layerId);
    if (!layer) {
      return;
    }

    const nextView = viewModeForLayerSide(layer);
    if (nextView) {
      set({ viewMode: nextView });
    }

    if (isGcodeLayer(layer)) {
      if (layer.type === "outline" || layer.type === "drill") {
        get().setActiveOp("mill");
      } else {
        get().setActiveOp("exposure");
      }
    }
  },

  setLayerOpacity: (layerId, opacity) =>
    set((state) => ({ layerOpacities: { ...state.layerOpacities, [layerId]: opacity } })),

  setLayerColor: (layerId, color) =>
    set((state) => ({ layerColors: { ...state.layerColors, [layerId]: color.toLowerCase() } })),

  resetLayerColor: (layerId) =>
    set((state) => {
      if (!(layerId in state.layerColors)) {
        return {};
      }
      const next = { ...state.layerColors };
      delete next[layerId];
      return { layerColors: next };
    }),

  changeDisplayUnit: (unit) => {
    const { displayUnit, gridStep } = get();
    if (unit === displayUnit) {
      return;
    }
    const nextStep = fromMm(toMm(gridStep, displayUnit), unit);
    const options = GRID_STEP_OPTIONS[unit];
    const closest = options.reduce((best, option) =>
      Math.abs(option - nextStep) < Math.abs(best - nextStep) ? option : best,
    );
    set({ displayUnit: unit, gridStep: closest });
  },
});

import type { ExposurePlanSettings } from "../cam/exposure";
import type { EngraveChain } from "../cam/serpentine";
import type { GcodeJob } from "../cam/gcode";
import type { BoardViewMode } from "../viewer/viewMode";
import type { DisplayUnit } from "../viewer/units";
import type { GridStyle } from "../viewer/gridStyle";

export type SavedViewerTool = "select" | "pan" | "measure-distance" | "measure-angle";

export const PROJECT_FILE_VERSION = 1 as const;
export const PROJECT_FILE_EXTENSION = ".gerber-expose.json";

export type SavedOperationKind = "exposure" | "mill";

export type ProjectSource =
  | { kind: "sample"; id: string }
  | { kind: "inline"; files: Array<{ name: string; content: string }> };

export interface SavedGcodeResult {
  job: GcodeJob;
  engraveLineCount: number;
  chainCount: number;
  ringCount: number;
  /** Legacy field — ignored on save, rebuilt on restore when missing. */
  displayChains?: EngraveChain[];
  geometryFingerprint: string | null;
}

export interface SavedOperationState {
  settings: ExposurePlanSettings;
  layerId: string | null;
  showHatch: boolean;
  gcode?: SavedGcodeResult;
}

export interface LaserProjectV1 {
  version: typeof PROJECT_FILE_VERSION;
  source: ProjectSource;
  ui: {
    viewMode: BoardViewMode;
    visibleLayerIds: string[];
    selectedLayerId: string | null;
    layerOpacities: Record<string, number>;
    layerColors?: Record<string, string>;
    exposureLayerId: string | null;
    displayUnit: DisplayUnit;
    gridStep: number;
    gridStyle?: GridStyle;
    flipHorizontal: boolean;
    showHatch: boolean;
    viewerTool: SavedViewerTool;
    activeOperation?: SavedOperationKind;
  };
  exposure: ExposurePlanSettings;
  gcode?: SavedGcodeResult;
  /** Per-operation state. Absent in legacy single-op files. */
  operations?: Partial<Record<"exposure" | "mill" | "drill" | "outline", SavedOperationState>>;
}

/** Fully-resolved per-operation state used at the App level (with display chains). */
export interface OperationSessionState {
  settings: ExposurePlanSettings;
  layerId: string | null;
  showHatch: boolean;
  job: GcodeJob | null;
  engraveLineCount: number;
  chainCount: number;
  ringCount: number;
  displayChains: EngraveChain[];
  geometryFingerprint: string | null;
}

export interface ProjectSnapshotInput {
  source: ProjectSource;
  viewMode: BoardViewMode;
  visibleLayerIds: Set<string>;
  selectedLayerId: string | null;
  layerOpacities: Record<string, number>;
  layerColors: Record<string, string>;
  displayUnit: DisplayUnit;
  gridStep: number;
  gridStyle: GridStyle;
  flipHorizontal: boolean;
  viewerTool: SavedViewerTool;
  activeOperation: SavedOperationKind;
  operations: Record<SavedOperationKind, OperationSessionState>;
}

export interface RestoredSessionUi {
  viewMode: BoardViewMode;
  visibleLayerIds: Set<string>;
  selectedLayerId: string | null;
  layerOpacities: Record<string, number>;
  layerColors: Record<string, string>;
  displayUnit: DisplayUnit;
  gridStep: number;
  gridStyle: GridStyle;
  flipHorizontal: boolean;
  viewerTool: SavedViewerTool;
  activeOperation: SavedOperationKind;
  operations: Record<SavedOperationKind, OperationSessionState>;
}

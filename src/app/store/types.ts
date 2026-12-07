import type { ExposurePlanSettings } from "../../lib/cam/exposure";
import type { CamMesh } from "../../lib/cam/boardPlan";
import type { GcodeJob } from "../../lib/cam/gcode";
import type { GcodeSimMotion } from "../../lib/cam/gcodeSimTiming";
import type { EngraveChain } from "../../lib/cam/serpentine";
import type { OperationKind } from "../../lib/machine";
import type { LayerSlice } from "./layerSlice";
import type { MachineSlice } from "./machineSlice";
import type { OperationSlice } from "./operationSlice";
import type { ProjectSlice } from "./projectSlice";
import type { UiSlice } from "./uiSlice";

export interface OperationPreviewSnapshot {
  op: OperationKind;
  job: GcodeJob | null;
  displayChains: EngraveChain[];
  displayMesh?: CamMesh | null;
  showHatch: boolean;
  drillMode: boolean;
  spotDiameterSource: number | undefined;
  toolDiameterSource: number | undefined;
  engraveLengthMm: number;
  /** Estimated real job duration (sec) from G-code motion model. */
  simDurationSec: number;
  simMotion: GcodeSimMotion | null;
  feedRate: number;
  previewStale: boolean;
  generating: boolean;
  /** Serializable slice for autosave / project files. */
  settings: ExposurePlanSettings;
  layerId: string | null;
  engraveLineCount: number;
  chainCount: number;
  ringCount: number;
  geometryFingerprint: string | null;
}

export interface OperationInitialState {
  settings?: ExposurePlanSettings;
  layerId?: string | null;
  showHatch?: boolean;
  job?: GcodeJob | null;
  displayChains?: EngraveChain[];
  engraveLineCount?: number;
  chainCount?: number;
  ringCount?: number;
  geometryFingerprint?: string | null;
}

export type OperationPreviews = Record<OperationKind, OperationPreviewSnapshot | null>;
export type OperationInitialStates = Record<OperationKind, OperationInitialState | undefined>;

/** Same shape as React's `SetStateAction` so store setters accept updater functions. */
export type Updater<T> = T | ((prev: T) => T);

export type AppState = ProjectSlice & LayerSlice & OperationSlice & MachineSlice & UiSlice;

export type AppSet = (partial: Partial<AppState> | ((state: AppState) => Partial<AppState>)) => void;
export type AppGet = () => AppState;
export type AppSliceCreator<T> = (set: AppSet, get: AppGet) => T;

export function resolveUpdater<T>(next: Updater<T>, prev: T): T {
  return typeof next === "function" ? (next as (prev: T) => T)(prev) : next;
}

import type { MutableRefObject } from "react";

import type { EngraveChain } from "../../lib/cam/serpentine";
import type { CamMesh } from "../../lib/cam/boardPlan";
import type { SourceUnits } from "../../lib/gerber/sourceUnits";
import type { CamSimUiRefs } from "../../lib/viewer/camSimUi";
import type { GcodeJob } from "../../lib/cam/gcode";
import type { GcodeSimMap } from "../../lib/cam/gcodeSimMap";
import type { GcodeSimMotion } from "../../lib/cam/gcodeSimTiming";
import type { BoardScene } from "../../lib/viewer/boardScene";
import type { GridStyle } from "../../lib/viewer/gridStyle";
import type { DisplayUnit } from "../../lib/viewer/units";
import type { BoardViewMode } from "../../lib/viewer/viewMode";
import type { ViewerTool } from "../ViewerToolsIsland";

export interface ViewerActions {
  fitView: () => void;
  resetView: () => void;
  /** Rewind CAM burn preview to the start (playback progress lives in refs while playing). */
  resetCamSim: () => void;
}

export interface BoardViewerProps {
  boardScene: BoardScene | null;
  camChains?: EngraveChain[];
  camMesh?: CamMesh | null;
  camOverlayVisible?: boolean;
  camSimActive?: boolean;
  /** Real machine job in progress — incremental 2D burn trail (not preview sim). */
  liveExecutionActive?: boolean;
  /** Imperative stream progress 0–1 — updated without React re-renders. */
  liveExecutionProgressRef?: MutableRefObject<number>;
  /** Set synchronously when GRBL streaming starts/stops (before React machine status). */
  liveExecutionStreamingRef?: MutableRefObject<boolean>;
  /** Stream line ack count — used for drill/travel-only live head position. */
  liveExecutionSentRef?: MutableRefObject<number>;
  liveExecutionTickRef?: MutableRefObject<(() => void) | null>;
  camSimPlaying?: boolean;
  camSimProgress?: number;
  camSimSpeed?: number;
  camSimFeedRate?: number;
  camSimLengthMm?: number;
  /** Job duration from G-code motion model; drives playback when > 0. */
  camSimDurationSec?: number;
  camSimMotion?: GcodeSimMotion | null;
  camJob?: GcodeJob | null;
  camSimUiRef?: MutableRefObject<CamSimUiRefs>;
  gcodeSimMapRef?: MutableRefObject<GcodeSimMap | null>;
  onCamSimComplete?: () => void;
  /** Laser spot diameter in Gerber/source units. */
  camSpotDiameterSource?: number;
  /** Mill tool diameter in Gerber/source units (drill mode circle-milling width). */
  camToolDiameterSource?: number;
  /** Render the CAM overlay as drilled bores (holes) rather than laser burn lines. */
  camDrillMode?: boolean;
  /** Toolhead work position in display (source) coordinates, or null when unknown. */
  headMarkerSource?: [number, number] | null;
  /** Machine bed bounds in display coords: [minX, minY, maxX, maxY]. */
  workAreaSource?: [number, number, number, number] | null;
  /** Work origin (zero) in display coords. */
  workZeroSource?: [number, number] | null;
  /** Draw the toolhead dot during simulation playback. */
  camSimShowHead?: boolean;
  viewMode?: BoardViewMode;
  viewBox: [number, number, number, number];
  sourceUnits: SourceUnits;
  unit: DisplayUnit;
  gridStep: number;
  gridStyle?: GridStyle;
  flipHorizontal?: boolean;
  /** Pan tool must be active for left-drag pan; wheel zoom is always enabled. */
  viewerTool?: ViewerTool;
  /** Absolute job origin mode: Alt+drag updates placeX/Y (mm). */
  placementActive?: boolean;
  placeX?: number;
  placeY?: number;
  onPlacementChange?: (placeX: number, placeY: number) => void;
  onPlacementCommit?: () => void;
  onStatusChange?: (status: {
    cursor: { x: number; y: number } | null;
    zoom: number;
    measureMm?: number | null;
    measureAngleDeg?: number | null;
  }) => void;
  onRegisterActions?: (actions: ViewerActions) => void;
}

/** BoardViewerProps after destructuring defaults have been applied. */
export type ResolvedViewerProps = BoardViewerProps &
  Required<
    Pick<
      BoardViewerProps,
      | "camMesh"
      | "camOverlayVisible"
      | "camSimActive"
      | "liveExecutionActive"
      | "camSimPlaying"
      | "camSimProgress"
      | "camSimSpeed"
      | "camSimFeedRate"
      | "camSimLengthMm"
      | "camSimDurationSec"
      | "camSimMotion"
      | "camJob"
      | "camDrillMode"
      | "headMarkerSource"
      | "workAreaSource"
      | "workZeroSource"
      | "camSimShowHead"
      | "viewMode"
      | "gridStyle"
      | "flipHorizontal"
      | "viewerTool"
      | "placementActive"
      | "placeX"
      | "placeY"
    >
  >;

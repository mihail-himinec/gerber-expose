import { useCallback, useEffect, useMemo, useRef, type MutableRefObject } from "react";

import type { EngraveChain } from "../lib/cam/serpentine";
import { boardPixelSize, pxToMm, PX_PER_MM } from "../lib/viewer/displayScale";
import { viewBoxToMm } from "../lib/gerber/sourceUnits";
import type { SourceUnits } from "../lib/gerber/sourceUnits";
import { drawCamOverlay, drawMachineOverlay } from "../lib/viewer/camCanvas";
import type { CamSimUiRefs } from "../lib/viewer/camSimUi";
import { buildEngravePathIndex, pointAtDistance, type EngravePathIndex } from "../lib/viewer/camEngravePath";
import { drawCamSimulation, resetCamSimulation } from "../lib/viewer/camSimulation";
import { gcodeSimCutLengthMm, jobMmToDisplay, loopPassProgress } from "../lib/viewer/jobDisplayMap";
import type { GcodeJob } from "../lib/cam/gcode";
import type { GcodeSimMap } from "../lib/cam/gcodeSimMap";
import { engraveProgressAtLineCount, jobMmAtStreamLine } from "../lib/cam/gcodeSimMap";
import { sampleGcodeSimMotion, type GcodeSimMotion } from "../lib/cam/gcodeSimTiming";
import type { BoardScene } from "../lib/viewer/boardScene";
import { drawBoard } from "../lib/viewer/boardRenderer";
import { drawViewerGrid } from "../lib/viewer/gridCanvas";
import type { GridStyle } from "../lib/viewer/gridStyle";
import { toMm, type DisplayUnit } from "../lib/viewer/units";
import type { BoardViewMode } from "../lib/viewer/viewMode";
import type { ViewerTool } from "./ViewerToolsIsland";

function camChainsFingerprint(chains: EngraveChain[]): string {
  if (chains.length === 0) {
    return "";
  }
  let pointCount = 0;
  for (const chain of chains) {
    pointCount += chain.points.length;
  }
  return `${chains.length}:${pointCount}`;
}

function isHoleJobChains(chains: EngraveChain[]): boolean {
  const drawable = chains.filter((chain) => chain.points.length >= 2);
  if (drawable.length === 0) {
    return false;
  }
  // Only explicit bore/path kinds — never treat hatch scanlines as a hole job
  // (exposure fills have thousands of short chains and would false-positive).
  if (drawable.some((chain) => chain.kind === "bore")) {
    return true;
  }
  const pathOnly = drawable.every((chain) => chain.kind === "path" || chain.kind === "bore");
  return pathOnly && drawable.length > 0;
}

export interface ViewerActions {
  fitView: () => void;
  resetView: () => void;
  /** Rewind CAM burn preview to the start (playback progress lives in refs while playing). */
  resetCamSim: () => void;
}

interface BoardViewerProps {
  boardScene: BoardScene | null;
  camChains?: EngraveChain[];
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
  onStatusChange?: (status: { cursor: { x: number; y: number } | null; zoom: number }) => void;
  onRegisterActions?: (actions: ViewerActions) => void;
}

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;

const BOARD_SPACE_PAN = { x: 0, y: 0 };
const BOARD_SPACE_SCALE = 1;
/** Board-space padding so outward mill outlines are not clipped by the board box. */
const CAM_BOARD_PAD_PX = 120;
/** Extra canvas margin so stage-level machine overlays are not clipped at the edge. */
const MACHINE_OVERLAY_PAD_PX = 28;

export function BoardViewer({
  boardScene,
  camChains,
  camOverlayVisible = false,
  camSimActive = false,
  liveExecutionActive = false,
  liveExecutionProgressRef,
  liveExecutionStreamingRef,
  liveExecutionSentRef,
  liveExecutionTickRef,
  camSimPlaying = false,
  camSimProgress = 0,
  camSimSpeed = 10,
  camSimFeedRate = 3000,
  camSimLengthMm = 0,
  camSimDurationSec = 0,
  camSimMotion = null,
  camJob = null,
  camSimUiRef,
  gcodeSimMapRef,
  onCamSimComplete,
  camSpotDiameterSource,
  camToolDiameterSource,
  camDrillMode = false,
  headMarkerSource = null,
  workAreaSource = null,
  workZeroSource = null,
  camSimShowHead = true,
  viewMode = "top",
  viewBox,
  sourceUnits,
  unit,
  gridStep,
  gridStyle = "lines",
  flipHorizontal = false,
  viewerTool = "pan",
  placementActive = false,
  placeX = 0,
  placeY = 0,
  onPlacementChange,
  onPlacementCommit,
  onStatusChange,
  onRegisterActions,
}: BoardViewerProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const gridCanvasRef = useRef<HTMLCanvasElement>(null);
  const bedCanvasRef = useRef<HTMLCanvasElement>(null);
  const boardCanvasRef = useRef<HTMLCanvasElement>(null);
  const camCanvasRef = useRef<HTMLCanvasElement>(null);
  const headCanvasRef = useRef<HTMLCanvasElement>(null);
  const boardSceneRef = useRef<BoardScene | null>(boardScene);
  boardSceneRef.current = boardScene;

  const fitScaleRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const draggingRef = useRef(false);
  const placingRef = useRef(false);
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const placeStartRef = useRef({ x: 0, y: 0, placeX: 0, placeY: 0 });
  const placementActiveRef = useRef(placementActive);
  const placeXRef = useRef(placeX);
  const placeYRef = useRef(placeY);
  const onPlacementChangeRef = useRef(onPlacementChange);
  const onPlacementCommitRef = useRef(onPlacementCommit);

  const viewRafRef = useRef<number | null>(null);
  const statusRafRef = useRef<number | null>(null);
  const pendingCursorRef = useRef<{ x: number; y: number } | null>(null);

  const viewBoxMm = useMemo(() => viewBoxToMm(viewBox, sourceUnits), [viewBox, sourceUnits]);
  const { widthPx, heightPx } = boardPixelSize(viewBox, sourceUnits);
  const stepMm = toMm(gridStep, unit);

  const viewBoxRef = useRef(viewBox);
  const viewBoxMmRef = useRef(viewBoxMm);
  const stepMmRef = useRef(stepMm);
  const gridStyleRef = useRef(gridStyle);
  const widthPxRef = useRef(widthPx);
  const heightPxRef = useRef(heightPx);
  const camSpotDiameterSourceRef = useRef(camSpotDiameterSource);
  const camToolDiameterSourceRef = useRef(camToolDiameterSource);
  const camDrillModeRef = useRef(camDrillMode);
  const camChainsRef = useRef(camChains ?? []);
  const camOverlayVisibleRef = useRef(camOverlayVisible);
  const camSimActiveRef = useRef(camSimActive);
  const liveExecutionActiveRef = useRef(liveExecutionActive);
  const liveExecutionProgressSourceRef = useRef(liveExecutionProgressRef);
  const liveExecutionStreamingSourceRef = useRef(liveExecutionStreamingRef);
  const liveExecutionSentSourceRef = useRef(liveExecutionSentRef);
  const camSimPlayingRef = useRef(camSimPlaying);
  const camSimProgressRef = useRef(camSimProgress);
  const camSimSpeedRef = useRef(camSimSpeed);
  const camSimFeedRateRef = useRef(camSimFeedRate);
  const camSimLengthMmRef = useRef(camSimLengthMm);
  const camSimDurationSecRef = useRef(camSimDurationSec);
  const camSimMotionRef = useRef(camSimMotion);
  const camJobRef = useRef(camJob);
  const sourceUnitsRef = useRef(sourceUnits);
  const viewModeRef = useRef(viewMode);
  const flipHorizontalRef = useRef(flipHorizontal);
  const viewerToolRef = useRef(viewerTool);
  const headMarkerRef = useRef(headMarkerSource);
  const workAreaRef = useRef(workAreaSource);
  const workZeroRef = useRef(workZeroSource);
  const camSimShowHeadRef = useRef(camSimShowHead);
  /** Sim / burn head in source coords — drawn on the stage head layer (not clipped by board). */
  const pathHeadRef = useRef<[number, number] | null>(null);
  viewBoxRef.current = viewBox;
  viewBoxMmRef.current = viewBoxMm;
  stepMmRef.current = stepMm;
  gridStyleRef.current = gridStyle;
  widthPxRef.current = widthPx;
  heightPxRef.current = heightPx;
  camSpotDiameterSourceRef.current = camSpotDiameterSource;
  camToolDiameterSourceRef.current = camToolDiameterSource;
  camDrillModeRef.current = camDrillMode;
  camChainsRef.current = camChains ?? [];
  camOverlayVisibleRef.current = camOverlayVisible;
  camSimActiveRef.current = camSimActive;
  liveExecutionActiveRef.current = liveExecutionActive;
  liveExecutionProgressSourceRef.current = liveExecutionProgressRef;
  liveExecutionStreamingSourceRef.current = liveExecutionStreamingRef;
  liveExecutionSentSourceRef.current = liveExecutionSentRef;
  camSimPlayingRef.current = camSimPlaying;
  camSimSpeedRef.current = camSimSpeed;
  camSimFeedRateRef.current = camSimFeedRate;
  camSimLengthMmRef.current = camSimLengthMm;
  camSimDurationSecRef.current = camSimDurationSec;
  camSimMotionRef.current = camSimMotion;
  camJobRef.current = camJob;
  sourceUnitsRef.current = sourceUnits;
  viewModeRef.current = viewMode;
  flipHorizontalRef.current = flipHorizontal;
  viewerToolRef.current = viewerTool;
  placementActiveRef.current = placementActive;
  placeXRef.current = placeX;
  placeYRef.current = placeY;
  onPlacementChangeRef.current = onPlacementChange;
  onPlacementCommitRef.current = onPlacementCommit;
  headMarkerRef.current = headMarkerSource;
  workAreaRef.current = workAreaSource;
  workZeroRef.current = workZeroSource;
  camSimShowHeadRef.current = camSimShowHead;

  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;
  const onCamSimCompleteRef = useRef(onCamSimComplete);
  onCamSimCompleteRef.current = onCamSimComplete;
  const camSimUiRefProp = useRef(camSimUiRef);
  camSimUiRefProp.current = camSimUiRef;
  const gcodeSimMapRefProp = useRef(gcodeSimMapRef);
  gcodeSimMapRefProp.current = gcodeSimMapRef;

  const readLiveProgress = useCallback((): number => {
    return liveExecutionProgressSourceRef.current?.current ?? 0;
  }, []);

  const lastLivePaintRef = useRef({ sent: -1, progress: -1 });
  const holeJobRef = useRef(false);

  const resolveLiveHeadOverride = useCallback(
    (pathIndex: EngravePathIndex, traveled: number): [number, number] | null => {
      // Laser exposure: keep the head on the burn trail (same as the simulator).
      if (!camDrillModeRef.current) {
        return pointAtDistance(pathIndex, traveled);
      }

      // Drill / mill: G0 travels between holes are not in the engrave path —
      // take XY from acknowledged G-code lines.
      const sent = liveExecutionSentSourceRef.current?.current ?? 0;
      const job = camJobRef.current;
      const chains = camChainsRef.current;
      const map = gcodeSimMapRefProp.current?.current;
      if (job && sent > 0) {
        const pos = jobMmAtStreamLine(map, sent);
        if (pos) {
          const mapped = jobMmToDisplay(
            pos.xMm,
            pos.yMm,
            job,
            chains,
            sourceUnitsRef.current,
          );
          if (mapped) {
            return mapped;
          }
        }
      }
      return pointAtDistance(pathIndex, traveled);
    },
    [],
  );

  const isLiveBurnActive = useCallback((): boolean => {
    return (
      liveExecutionActiveRef.current ||
      liveExecutionStreamingSourceRef.current?.current === true ||
      readLiveProgress() > 0
    );
  }, [readLiveProgress]);
  const pathIndexRef = useRef<EngravePathIndex | null>(null);
  const camChainsFingerprintRef = useRef("");
  const wasLiveExecutionActiveRef = useRef(false);
  const gcodeSegHintRef = useRef(0);
  const lastGcodeLineRef = useRef(-1);
  const viewPassRef = useRef<"pan" | "full">("pan");

  const syncContentTransform = useCallback(() => {
    const content = contentRef.current;
    if (!content) {
      return;
    }
    const pan = panRef.current;
    const totalScale = fitScaleRef.current * zoomRef.current;
    content.style.transform = `translate(${pan.x}px, ${pan.y}px) scale(${totalScale})`;
  }, []);

  const redrawGridLayer = useCallback(() => {
    const stage = stageRef.current;
    const gridCanvas = gridCanvasRef.current;
    if (!stage || !gridCanvas) {
      return;
    }

    const pan = panRef.current;
    const totalScale = fitScaleRef.current * zoomRef.current;
    drawViewerGrid(
      gridCanvas,
      stage.clientWidth,
      stage.clientHeight,
      pan,
      totalScale,
      viewBoxMmRef.current,
      stepMmRef.current,
      // Grid follows the bed (absolute machine mm), not the flipped board artwork.
      false,
      widthPxRef.current,
      heightPxRef.current,
      gridStyleRef.current,
    );
  }, []);

  const redrawCamLayer = useCallback(() => {
    const camCanvas = camCanvasRef.current;
    if (!camCanvas) {
      return;
    }

    const boardW = widthPxRef.current;
    const boardH = heightPxRef.current;
    const spotSource = camSpotDiameterSourceRef.current;
    const chains = camChainsRef.current;
    const cssScale = fitScaleRef.current * zoomRef.current;
    const pad = CAM_BOARD_PAD_PX;
    const camOptions = {
      chains,
      viewBox: viewBoxRef.current,
      boardWidthPx: boardW,
      boardHeightPx: boardH,
      spotDiameterSource: spotSource ?? 0,
      toolDiameterSource: camToolDiameterSourceRef.current,
      viewMode: "top" as const,
      flipHorizontal: flipHorizontalRef.current,
      pan: { x: pad, y: pad },
      totalScale: BOARD_SPACE_SCALE,
      cssScale,
      drillMode: camDrillModeRef.current,
    };
    const toolSource = camToolDiameterSourceRef.current;
    const showCam =
      chains.length > 0 &&
      ((spotSource != null && spotSource > 0) || (toolSource != null && toolSource > 0));
    const cssW = boardW + pad * 2;
    const cssH = boardH + pad * 2;

    if (showCam && isLiveBurnActive()) {
      let pathIndex = pathIndexRef.current;
      if (!pathIndex) {
        pathIndex = buildEngravePathIndex(chains);
        pathIndexRef.current = pathIndex;
        holeJobRef.current = isHoleJobChains(chains);
      }
      if (pathIndex) {
        const sent = liveExecutionSentSourceRef.current?.current ?? 0;
        const map = gcodeSimMapRefProp.current?.current;
        // Laser: G1-length progress (keeps hatch on the toolhead). Drill: line ratio.
        const progress01 = Math.max(
          0,
          Math.min(
            1,
            map && !camDrillModeRef.current
              ? engraveProgressAtLineCount(map, sent)
              : readLiveProgress(),
          ),
        );
        const last = lastLivePaintRef.current;
        // Skip identical frames — GRBL may flush the same ack multiple times per RAF.
        if (last.sent === sent && Math.abs(last.progress - progress01) < 1e-9) {
          return;
        }
        lastLivePaintRef.current = { sent, progress: progress01 };

        const traveled = progress01 * pathIndex.totalLength;
        const headOverride = resolveLiveHeadOverride(pathIndex, traveled);
        // Draw the head on the CAM canvas (same transform as the burn trail).
        // The stage head layer uses a different pan/pad path and was sitting above the line.
        pathHeadRef.current = null;
        drawCamSimulation(
          camCanvas,
          cssW,
          cssH,
          {
            ...camOptions,
            headOverride: headOverride ?? undefined,
          },
          pathIndex,
          traveled,
          Boolean(camSimShowHeadRef.current && headOverride),
        );
        camCanvas.style.visibility = "visible";
        redrawHeadLayerRef.current?.();
      } else {
        const ctx = camCanvas.getContext("2d");
        if (ctx) {
          ctx.clearRect(0, 0, camCanvas.width, camCanvas.height);
        }
        camCanvas.style.visibility = "hidden";
      }
      return;
    }

    if (showCam && camSimActiveRef.current) {
      const pathIndex = pathIndexRef.current;
      if (pathIndex) {
        drawCamSimulation(
          camCanvas,
          cssW,
          cssH,
          camOptions,
          pathIndex,
          camSimProgressRef.current * pathIndex.totalLength,
          false,
        );
        camCanvas.style.visibility = "visible";
      }
      return;
    }

    if (showCam && camOverlayVisibleRef.current && !isLiveBurnActive() && readLiveProgress() <= 0) {
      drawCamOverlay(camCanvas, cssW, cssH, camOptions);
      camCanvas.style.visibility = "visible";
      return;
    }

    const ctx = camCanvas.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, camCanvas.width, camCanvas.height);
    }
    camCanvas.style.visibility = "hidden";
  }, [isLiveBurnActive, readLiveProgress, resolveLiveHeadOverride]);

  const redrawCamLayerRef = useRef(redrawCamLayer);
  redrawCamLayerRef.current = redrawCamLayer;

  const redrawHeadLayerRef = useRef<(() => void) | null>(null);

  const redrawHeadLayer = useCallback(() => {
    const stage = stageRef.current;
    const headCanvas = headCanvasRef.current;
    const bedCanvas = bedCanvasRef.current;
    if (!stage || !headCanvas) {
      return;
    }

    const boardW = widthPxRef.current;
    const boardH = heightPxRef.current;
    const marker =
      (isLiveBurnActive() && pathHeadRef.current) ||
      headMarkerRef.current ||
      (camSimShowHeadRef.current ? pathHeadRef.current : null);
    const area = workAreaRef.current;
    const zero = workZeroRef.current;
    const pan = panRef.current;
    const totalScale = fitScaleRef.current * zoomRef.current;
    const pad = MACHINE_OVERLAY_PAD_PX;
    const cssW = stage.clientWidth + pad * 2;
    const cssH = stage.clientHeight + pad * 2;
    const overlayOpts = {
      viewBox: viewBoxRef.current,
      boardWidthPx: boardW,
      boardHeightPx: boardH,
      viewMode: "top" as const,
      // Bed / zero / head stay in absolute machine coords; only board+CAM flip.
      flipHorizontal: false,
      pan: { x: pan.x + pad, y: pan.y + pad },
      totalScale,
      cssScale: 1,
      toolDiameterSource: camDrillModeRef.current
        ? camToolDiameterSourceRef.current
        : undefined,
    };

    if (bedCanvas) {
      if (area) {
        drawMachineOverlay(bedCanvas, cssW, cssH, overlayOpts, { workArea: area }, "bed");
        bedCanvas.style.visibility = "visible";
      } else {
        const bedCtx = bedCanvas.getContext("2d");
        if (bedCtx) {
          bedCtx.clearRect(0, 0, bedCanvas.width, bedCanvas.height);
        }
        bedCanvas.style.visibility = "hidden";
      }
    }

    if (marker || zero) {
      drawMachineOverlay(
        headCanvas,
        cssW,
        cssH,
        overlayOpts,
        { workZero: zero, head: marker },
        "markers",
      );
      headCanvas.style.visibility = "visible";
      return;
    }

    const ctx = headCanvas.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, headCanvas.width, headCanvas.height);
    }
    headCanvas.style.visibility = "hidden";
  }, []);

  redrawHeadLayerRef.current = redrawHeadLayer;

  const redrawBoardLayer = useCallback(() => {
    const boardCanvas = boardCanvasRef.current;
    if (!boardCanvas) {
      return;
    }

    const boardW = widthPxRef.current;
    const boardH = heightPxRef.current;
    const scene = boardSceneRef.current;
    if (scene) {
      drawBoard(boardCanvas, scene, {
        cssWidth: boardW,
        cssHeight: boardH,
        boardWidthPx: boardW,
        boardHeightPx: boardH,
        pan: BOARD_SPACE_PAN,
        totalScale: BOARD_SPACE_SCALE,
        viewMode: viewModeRef.current,
        flipHorizontal: flipHorizontalRef.current,
      });
      return;
    }

    const ctx = boardCanvas.getContext("2d");
    if (ctx) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, boardCanvas.width, boardCanvas.height);
    }
  }, []);

  const applyPanView = useCallback(() => {
    syncContentTransform();
    redrawGridLayer();
    redrawHeadLayer();
  }, [syncContentTransform, redrawGridLayer, redrawHeadLayer]);

  const applyFullView = useCallback(() => {
    syncContentTransform();
    redrawGridLayer();
    redrawBoardLayer();
    redrawCamLayer();
    redrawHeadLayer();
  }, [syncContentTransform, redrawGridLayer, redrawBoardLayer, redrawCamLayer, redrawHeadLayer]);

  const applyFullViewRef = useRef(applyFullView);
  applyFullViewRef.current = applyFullView;

  const applyPanViewRef = useRef(applyPanView);
  applyPanViewRef.current = applyPanView;

  const applyCamFrame = useCallback(() => {
    const camCanvas = camCanvasRef.current;
    if (!camCanvas || !camSimActiveRef.current) {
      return;
    }

    const pathIndex = pathIndexRef.current;
    const spotSource = camSpotDiameterSourceRef.current;
    const toolSource = camToolDiameterSourceRef.current;
    const chains = camChainsRef.current;
    const hasTool =
      (spotSource != null && spotSource > 0) || (toolSource != null && toolSource > 0);
    if (!pathIndex || !hasTool || chains.length === 0) {
      return;
    }

    const boardW = widthPxRef.current;
    const boardH = heightPxRef.current;
    const progress = camSimProgressRef.current;
    const motion = camSimMotionRef.current;
    const job = camJobRef.current;
    const durationSec = camSimDurationSecRef.current;
    const cssScale = fitScaleRef.current * zoomRef.current;
    const pad = CAM_BOARD_PAD_PX;

    let traveled = progress * pathIndex.totalLength;
    let headOverride: [number, number] | null = null;
    let simCutDistMm: number | undefined;
    let simLoopLengthMm: number | undefined;
    let simTotalCutMm: number | undefined;

    const holeJob = holeJobRef.current;

    if (motion && job && durationSec > 0) {
      const sample = sampleGcodeSimMotion(motion, progress * durationSec);
      const cutLenMm = gcodeSimCutLengthMm(motion);
      const loopMm = camSimLengthMmRef.current;
      if (cutLenMm > 1e-6) {
        if (holeJob) {
          // Linear through holes; per-hole perimeter passes are stacked in the drawer.
          traveled = (sample.cutDistMm / cutLenMm) * pathIndex.totalLength;
        } else {
          const pass = loopPassProgress(sample.cutDistMm, cutLenMm, loopMm, pathIndex.totalLength);
          traveled = pass.traveledInPass;
        }
        simCutDistMm = sample.cutDistMm;
        simLoopLengthMm = loopMm;
        simTotalCutMm = cutLenMm;
      } else if (holeJob) {
        // Plunge-only pecks have no XY cut — advance hole-by-hole on time.
        traveled = progress * pathIndex.totalLength;
      }
      headOverride = jobMmToDisplay(sample.xMm, sample.yMm, job, chains, sourceUnitsRef.current);
    } else {
      const loopMm = camSimLengthMmRef.current;
      if (loopMm > 1e-6 && durationSec > 0) {
        const feed = camSimFeedRateRef.current;
        const approxTotalCut = feed > 0 ? (feed / 60) * durationSec : loopMm;
        const cutDist = progress * approxTotalCut;
        if (holeJob) {
          traveled = progress * pathIndex.totalLength;
          simCutDistMm = cutDist;
          simLoopLengthMm = loopMm;
          simTotalCutMm = approxTotalCut;
        } else {
          const pass = loopPassProgress(cutDist, approxTotalCut, loopMm, pathIndex.totalLength);
          traveled = pass.traveledInPass;
          simCutDistMm = cutDist;
          simLoopLengthMm = loopMm;
          simTotalCutMm = approxTotalCut;
        }
      }
    }

    if (!headOverride) {
      headOverride = pointAtDistance(pathIndex, traveled);
    }
    // Same as live: head on CAM canvas so it shares the burn-trail transform.
    pathHeadRef.current = null;

    drawCamSimulation(
      camCanvas,
      boardW + pad * 2,
      boardH + pad * 2,
      {
        chains,
        viewBox: viewBoxRef.current,
        boardWidthPx: boardW,
        boardHeightPx: boardH,
        spotDiameterSource: spotSource ?? 0,
        toolDiameterSource: toolSource,
        viewMode: "top" as const,
        flipHorizontal: flipHorizontalRef.current,
        pan: { x: pad, y: pad },
        totalScale: BOARD_SPACE_SCALE,
        cssScale,
        drillMode: camDrillModeRef.current,
        headOverride,
        simCutDistMm,
        simLoopLengthMm,
        simTotalCutMm,
      },
      pathIndex,
      traveled,
      Boolean(camSimShowHeadRef.current && headOverride),
    );
    camCanvas.style.visibility = "visible";
    redrawHeadLayer();
  }, [redrawHeadLayer]);

  const scheduleViewUpdate = useCallback((fullRedraw = false) => {
    if (fullRedraw) {
      viewPassRef.current = "full";
    }
    if (viewRafRef.current != null) {
      return;
    }
    viewRafRef.current = requestAnimationFrame(() => {
      viewRafRef.current = null;
      const pass = viewPassRef.current;
      viewPassRef.current = "pan";
      try {
        if (pass === "full") {
          applyFullViewRef.current();
        } else {
          applyPanViewRef.current();
        }
      } catch (err) {
        console.error("BoardViewer view update failed:", err);
      }
    });
  }, []);

  const scheduleStatusUpdate = useCallback((cursor: { x: number; y: number } | null) => {
    pendingCursorRef.current = cursor;
    if (statusRafRef.current != null) {
      return;
    }
    statusRafRef.current = requestAnimationFrame(() => {
      statusRafRef.current = null;
      onStatusChangeRef.current?.({
        cursor: pendingCursorRef.current,
        // Relative to fit (100% = fitted). Wheel zoom changes this; pan does not.
        zoom: zoomRef.current * 100,
      });
    });
  }, []);

  const applyFit = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) {
      return;
    }

    const padding = 48;
    const nextFit = Math.max(
      Math.min(
        (stage.clientWidth - padding) / widthPx,
        (stage.clientHeight - padding) / heightPx,
      ),
      0.01,
    );

    fitScaleRef.current = nextFit;
    zoomRef.current = 1;
    panRef.current = {
      x: (stage.clientWidth - widthPx * nextFit) / 2,
      y: (stage.clientHeight - heightPx * nextFit) / 2,
    };

    applyFullViewRef.current();
    scheduleStatusUpdate(pendingCursorRef.current);
  }, [widthPx, heightPx, scheduleStatusUpdate]);

  const applyFitRef = useRef(applyFit);
  applyFitRef.current = applyFit;

  useEffect(() => {
    applyFitRef.current();
  }, [widthPx, heightPx]);

  // Fit only when a board first appears — later scene refreshes (opacity, hatch
  // dimming, placement edits) must not reset the user's pan/zoom.
  const hadBoardSceneRef = useRef(false);
  useEffect(() => {
    if (!boardScene) {
      hadBoardSceneRef.current = false;
      return;
    }
    if (!hadBoardSceneRef.current) {
      hadBoardSceneRef.current = true;
      applyFitRef.current();
    }
  }, [boardScene]);

  const resetCamSim = useCallback(() => {
    camSimProgressRef.current = 0;
    gcodeSegHintRef.current = 0;
    lastGcodeLineRef.current = -1;
    if (camSimActiveRef.current) {
      resetCamSimulation(camCanvasRef.current);
      applyCamFrame();
    }
  }, [applyCamFrame]);

  useEffect(() => {
    onRegisterActions?.({
      fitView: () => applyFitRef.current(),
      resetView: () => applyFitRef.current(),
      resetCamSim,
    });
  }, [resetCamSim, onRegisterActions]);

  useEffect(() => {
    if (camSimPlayingRef.current) {
      return;
    }
    const prev = camSimProgressRef.current;
    camSimProgressRef.current = camSimProgress;
    if (!camSimActiveRef.current) {
      return;
    }
    // Scrubbing backward needs a full burn reset; forward steps append incrementally.
    if (camSimProgress < prev - 1e-9) {
      resetCamSimulation(camCanvasRef.current);
    }
    applyCamFrame();
  }, [camSimProgress, applyCamFrame]);

  useEffect(() => {
    if (!liveExecutionActive) {
      if (wasLiveExecutionActiveRef.current) {
        resetCamSimulation(camCanvasRef.current);
        pathIndexRef.current = null;
        camChainsFingerprintRef.current = "";
      }
      wasLiveExecutionActiveRef.current = false;
      scheduleViewUpdate(true);
      return;
    }

    const starting = !wasLiveExecutionActiveRef.current;
    wasLiveExecutionActiveRef.current = true;

    const fingerprint = camChainsFingerprint(camChains ?? []);
    if (fingerprint !== camChainsFingerprintRef.current || !pathIndexRef.current) {
      camChainsFingerprintRef.current = fingerprint;
      if (camChains && camChains.length > 0) {
        pathIndexRef.current = buildEngravePathIndex(camChains);
        holeJobRef.current = isHoleJobChains(camChains);
      } else {
        pathIndexRef.current = null;
        holeJobRef.current = false;
      }
    }

    if (starting && (liveExecutionProgressSourceRef.current?.current ?? 0) <= 0) {
      resetCamSimulation(camCanvasRef.current);
      lastLivePaintRef.current = { sent: -1, progress: -1 };
    }

    scheduleViewUpdate(true);
  }, [liveExecutionActive, camChains, scheduleViewUpdate]);

  useEffect(() => {
    if (!liveExecutionTickRef) {
      return;
    }
    let raf = 0;
    let pending = false;
    // Cap live paints to ~20 fps — same ballpark as sim, independent of ack rate.
    const MIN_FRAME_MS = 50;
    let lastPaintAt = 0;

    liveExecutionTickRef.current = () => {
      if (pending) {
        return;
      }
      pending = true;
      const run = (now: number) => {
        pending = false;
        raf = 0;
        if (now - lastPaintAt < MIN_FRAME_MS) {
          pending = true;
          raf = requestAnimationFrame(run);
          return;
        }
        lastPaintAt = now;
        redrawCamLayerRef.current();
      };
      raf = requestAnimationFrame(run);
    };
    return () => {
      liveExecutionTickRef.current = null;
      if (raf) {
        cancelAnimationFrame(raf);
      }
    };
  }, [liveExecutionTickRef]);

  useEffect(() => {
    if (camChains && camChains.length > 0) {
      pathIndexRef.current = buildEngravePathIndex(camChains);
      holeJobRef.current = isHoleJobChains(camChains);
      gcodeSegHintRef.current = 0;
      lastGcodeLineRef.current = -1;
    } else {
      pathIndexRef.current = null;
      holeJobRef.current = false;
    }
  }, [camSimActive, camChains]);

  useEffect(() => {
    resetCamSimulation(camCanvasRef.current);
    if (camSimActive) {
      camSimProgressRef.current = camSimProgress;
      gcodeSegHintRef.current = 0;
      lastGcodeLineRef.current = -1;
    } else {
      pathHeadRef.current = null;
      redrawHeadLayer();
    }
  }, [camSimActive, redrawHeadLayer]);

  useEffect(() => {
    syncContentTransform();
    redrawGridLayer();
  }, [stepMm, gridStyle, syncContentTransform, redrawGridLayer]);

  useEffect(() => {
    redrawBoardLayer();
  }, [boardScene, viewMode, flipHorizontal, viewBoxMm, redrawBoardLayer]);

  useEffect(() => {
    redrawCamLayer();
  }, [
    camChains,
    camOverlayVisible,
    camSimActive,
    camSpotDiameterSource,
    camToolDiameterSource,
    camDrillMode,
    liveExecutionActive,
    flipHorizontal,
    redrawCamLayer,
  ]);

  useEffect(() => {
    redrawHeadLayer();
  }, [
    headMarkerSource,
    workAreaSource,
    workZeroSource,
    camToolDiameterSource,
    camDrillMode,
    redrawHeadLayer,
  ]);

  useEffect(() => {
    if (!camSimActive || !camSimPlaying) {
      return;
    }

    const durationSec = camSimDurationSecRef.current;
    const lengthMm = camSimLengthMmRef.current;
    if (durationSec <= 0 && lengthMm <= 0) {
      return;
    }

    let last = performance.now();
    let lastUiReport = 0;
    let raf = 0;

    function reportUi(progress: number): void {
      camSimUiRefProp.current?.current?.setProgress?.(progress);
      const map = gcodeSimMapRefProp.current?.current;
      if (!map) {
        return;
      }
      const { line, hint } = map.lineIndexAtProgress(progress, gcodeSegHintRef.current);
      gcodeSegHintRef.current = hint;
      if (line === lastGcodeLineRef.current) {
        return;
      }
      lastGcodeLineRef.current = line;
      camSimUiRefProp.current?.current?.setActiveLine?.(line);
    }

    const tick = (now: number) => {
      if (!camSimPlayingRef.current || !camSimActiveRef.current) {
        return;
      }

      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      let delta: number;
      const dur = camSimDurationSecRef.current;
      if (dur > 0) {
        delta = (dt * camSimSpeedRef.current) / dur;
      } else {
        const len = camSimLengthMmRef.current;
        if (len <= 0) {
          return;
        }
        delta = ((camSimFeedRateRef.current / 60) * camSimSpeedRef.current * dt) / len;
      }

      let next = camSimProgressRef.current + delta;

      if (next >= 1) {
        next = 1;
        camSimProgressRef.current = next;
        applyCamFrame();
        reportUi(next);
        onCamSimCompleteRef.current?.();
        return;
      }

      camSimProgressRef.current = next;
      applyCamFrame();

      if (now - lastUiReport >= 100) {
        reportUi(next);
        lastUiReport = now;
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [camSimActive, camSimPlaying, camSimLengthMm, camSimDurationSec, applyCamFrame]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) {
      return;
    }

    // Redraw directly (like the "fit" button) instead of via scheduleViewUpdate:
    // that path shares viewRafRef, which can get stuck non-null if a pending RAF
    // is dropped (tab hidden / window blurred), leaving resize a no-op until the
    // user clicks "fit". A dedicated local RAF is always reset, so resize is reliable.
    let resizeRaf: number | null = null;
    const observer = new ResizeObserver(() => {
      if (resizeRaf != null) {
        return;
      }
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = null;
        applyFullViewRef.current();
      });
    });
    observer.observe(stage);
    return () => {
      if (resizeRaf != null) {
        cancelAnimationFrame(resizeRaf);
      }
      observer.disconnect();
    };
  }, []);

  const endDrag = useCallback(() => {
    const wasPlacing = placingRef.current;
    draggingRef.current = false;
    placingRef.current = false;
    stageRef.current?.classList.remove("dragging");
    stageRef.current?.classList.remove("placing");
    if (wasPlacing) {
      onPlacementCommitRef.current?.();
    }
  }, []);

  const zoomAtScreenPoint = useCallback(
    (clientX: number, clientY: number, deltaY: number) => {
      const stage = stageRef.current;
      if (!stage) {
        return;
      }

      const factor = deltaY < 0 ? 1.12 : 1 / 1.12;
      const rect = stage.getBoundingClientRect();
      const localX = clientX - rect.left;
      const localY = clientY - rect.top;
      const fit = fitScaleRef.current;
      const prevZoom = zoomRef.current;
      const nextZoom = clampZoom(prevZoom * factor);
      const prevTotal = fit * prevZoom;
      const nextTotal = fit * nextZoom;
      const pan = panRef.current;

      zoomRef.current = nextZoom;
      panRef.current = {
        x: localX - ((localX - pan.x) * nextTotal) / prevTotal,
        y: localY - ((localY - pan.y) * nextTotal) / prevTotal,
      };

      syncContentTransform();
      // Bed/zero are absolute (not flipped with the board); redraw so they track pan/zoom.
      redrawHeadLayer();
      scheduleViewUpdate(true);
      scheduleStatusUpdate(pendingCursorRef.current);
    },
    [scheduleViewUpdate, scheduleStatusUpdate, syncContentTransform, redrawHeadLayer],
  );

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) {
      return;
    }

    function onWheel(event: WheelEvent) {
      event.preventDefault();
      event.stopPropagation();
      zoomAtScreenPoint(event.clientX, event.clientY, event.deltaY);
    }

    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [zoomAtScreenPoint]);

  useEffect(() => {
    return () => {
      // Must null refs after cancel — otherwise scheduleStatusUpdate /
      // scheduleViewUpdate see a stale id and permanently no-op (Strict Mode
      // remount and tab blur are common ways a pending RAF never runs its body).
      if (viewRafRef.current != null) {
        cancelAnimationFrame(viewRafRef.current);
        viewRafRef.current = null;
      }
      if (statusRafRef.current != null) {
        cancelAnimationFrame(statusRafRef.current);
        statusRafRef.current = null;
      }
    };
  }, []);

  const handlePointerDown = useCallback((event: React.PointerEvent) => {
    if (event.button !== 0 && event.button !== 1) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);

    const placeWithAlt = event.button === 0 && event.altKey && placementActiveRef.current;
    if (placeWithAlt) {
      placingRef.current = true;
      draggingRef.current = false;
      stageRef.current?.classList.add("placing");
      placeStartRef.current = {
        x: event.clientX,
        y: event.clientY,
        placeX: placeXRef.current,
        placeY: placeYRef.current,
      };
      return;
    }

    placingRef.current = false;
    draggingRef.current = true;
    stageRef.current?.classList.add("dragging");
    dragStartRef.current = {
      x: event.clientX,
      y: event.clientY,
      panX: panRef.current.x,
      panY: panRef.current.y,
    };
  }, []);

  const handlePointerMove = useCallback(
    (event: React.PointerEvent) => {
      const stage = stageRef.current;
      if (!stage) {
        return;
      }

      const scale = fitScaleRef.current * zoomRef.current;
      const rect = stage.getBoundingClientRect();
      const localX = (event.clientX - rect.left - panRef.current.x) / scale;
      const localY = (event.clientY - rect.top - panRef.current.y) / scale;
      const boardX = flipHorizontalRef.current ? widthPxRef.current - localX : localX;
      const [, minYMm] = viewBoxMmRef.current;

      scheduleStatusUpdate({
        x: viewBoxMmRef.current[0] + pxToMm(boardX),
        y: minYMm + pxToMm(localY),
      });

      if (placingRef.current) {
        const start = placeStartRef.current;
        const mmPerPx = 1 / (scale * PX_PER_MM);
        const dPlaceX = (event.clientX - start.x) * mmPerPx;
        const dPlaceY = -(event.clientY - start.y) * mmPerPx;
        const nextX = Math.round((start.placeX + dPlaceX) * 10) / 10;
        const nextY = Math.round((start.placeY + dPlaceY) * 10) / 10;
        if (nextX !== placeXRef.current || nextY !== placeYRef.current) {
          onPlacementChangeRef.current?.(nextX, nextY);
        }
        return;
      }

      if (!draggingRef.current) {
        return;
      }

      const start = dragStartRef.current;
      panRef.current = {
        x: start.panX + (event.clientX - start.x),
        y: start.panY + (event.clientY - start.y),
      };
      syncContentTransform();
      // Redraw bed/zero immediately so they track pan without waiting for the next frame.
      redrawHeadLayer();
      scheduleViewUpdate();
    },
    [scheduleViewUpdate, scheduleStatusUpdate, syncContentTransform, redrawHeadLayer],
  );

  const handlePointerUp = useCallback(
    (event: React.PointerEvent) => {
      if (draggingRef.current || placingRef.current) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      endDrag();
    },
    [endDrag],
  );

  const handlePointerCancel = useCallback(
    (event: React.PointerEvent) => {
      if (draggingRef.current || placingRef.current) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      endDrag();
    },
    [endDrag],
  );

  const handlePointerLeave = useCallback(() => {
    scheduleStatusUpdate(null);
  }, [scheduleStatusUpdate]);

  return (
    <section className="viewer-shell">
      <div
        ref={stageRef}
        className="viewer-stage viewer-stage--pan"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={handlePointerLeave}
      >
        <canvas ref={gridCanvasRef} className="viewer-stage-grid" aria-hidden />
        <canvas ref={bedCanvasRef} className="viewer-stage-bed" aria-hidden />
        <div
          ref={contentRef}
          className="viewer-stage-content"
          style={{ width: widthPx, height: heightPx }}
        >
          <canvas ref={boardCanvasRef} className="viewer-stage-board" aria-hidden />
          <canvas
            ref={camCanvasRef}
            className="viewer-stage-cam"
            style={{
              left: -CAM_BOARD_PAD_PX,
              top: -CAM_BOARD_PAD_PX,
              width: widthPx + CAM_BOARD_PAD_PX * 2,
              height: heightPx + CAM_BOARD_PAD_PX * 2,
            }}
            aria-hidden
          />
        </div>
        <canvas ref={headCanvasRef} className="viewer-stage-head" aria-hidden />
      </div>
    </section>
  );
}

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
}

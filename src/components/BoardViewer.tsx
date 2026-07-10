import { useCallback, useEffect, useMemo, useRef, type MutableRefObject } from "react";

import type { EngraveChain } from "../lib/cam/serpentine";
import { boardPixelSize, pxToMm } from "../lib/viewer/displayScale";
import { viewBoxToMm } from "../lib/gerber/sourceUnits";
import type { SourceUnits } from "../lib/gerber/sourceUnits";
import { drawCamOverlay, drawMachineOverlay } from "../lib/viewer/camCanvas";
import type { CamSimUiRefs } from "../lib/viewer/camSimUi";
import { buildEngravePathIndex, type EngravePathIndex } from "../lib/viewer/camEngravePath";
import { drawCamSimulation, resetCamSimulation } from "../lib/viewer/camSimulation";
import { gcodeSimCutLengthMm, jobMmToDisplay } from "../lib/viewer/jobDisplayMap";
import type { GcodeJob } from "../lib/cam/gcode";
import type { GcodeSimMap } from "../lib/cam/gcodeSimMap";
import { sampleGcodeSimMotion, type GcodeSimMotion } from "../lib/cam/gcodeSimTiming";
import type { BoardScene } from "../lib/viewer/boardScene";
import { drawBoard } from "../lib/viewer/boardRenderer";
import { drawViewerGrid } from "../lib/viewer/gridCanvas";
import type { GridStyle } from "../lib/viewer/gridStyle";
import { toMm, type DisplayUnit } from "../lib/viewer/units";
import type { BoardViewMode } from "../lib/viewer/viewMode";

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
  onStatusChange?: (status: { cursor: { x: number; y: number } | null; zoom: number }) => void;
  onRegisterActions?: (actions: ViewerActions) => void;
}

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;

export function BoardViewer({
  boardScene,
  camChains,
  camOverlayVisible = false,
  camSimActive = false,
  liveExecutionActive = false,
  liveExecutionProgressRef,
  liveExecutionStreamingRef,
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
  onStatusChange,
  onRegisterActions,
}: BoardViewerProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const gridCanvasRef = useRef<HTMLCanvasElement>(null);
  const boardCanvasRef = useRef<HTMLCanvasElement>(null);
  const camCanvasRef = useRef<HTMLCanvasElement>(null);
  const headCanvasRef = useRef<HTMLCanvasElement>(null);
  const boardSceneRef = useRef<BoardScene | null>(boardScene);
  boardSceneRef.current = boardScene;

  const fitScaleRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const draggingRef = useRef(false);
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });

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
  const camSimPlayingRef = useRef(camSimPlaying);
  const camSimProgressRef = useRef(camSimProgress);
  const camSimSpeedRef = useRef(camSimSpeed);
  const camSimFeedRateRef = useRef(camSimFeedRate);
  const camSimLengthMmRef = useRef(camSimLengthMm);
  const camSimDurationSecRef = useRef(camSimDurationSec);
  const camSimMotionRef = useRef(camSimMotion);
  const camJobRef = useRef(camJob);
  const viewModeRef = useRef(viewMode);
  const flipHorizontalRef = useRef(flipHorizontal);
  const headMarkerRef = useRef(headMarkerSource);
  const workAreaRef = useRef(workAreaSource);
  const workZeroRef = useRef(workZeroSource);
  const camSimShowHeadRef = useRef(camSimShowHead);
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
  camSimPlayingRef.current = camSimPlaying;
  camSimSpeedRef.current = camSimSpeed;
  camSimFeedRateRef.current = camSimFeedRate;
  camSimLengthMmRef.current = camSimLengthMm;
  camSimDurationSecRef.current = camSimDurationSec;
  camSimMotionRef.current = camSimMotion;
  camJobRef.current = camJob;
  viewModeRef.current = viewMode;
  flipHorizontalRef.current = flipHorizontal;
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

  const applyView = useCallback(() => {
    const stage = stageRef.current;
    const gridCanvas = gridCanvasRef.current;
    const boardCanvas = boardCanvasRef.current;
    const camCanvas = camCanvasRef.current;
    if (!stage) {
      return;
    }

    const pan = panRef.current;
    const totalScale = fitScaleRef.current * zoomRef.current;

    if (gridCanvas) {
      drawViewerGrid(
        gridCanvas,
        stage.clientWidth,
        stage.clientHeight,
        pan,
        totalScale,
        viewBoxMmRef.current,
        stepMmRef.current,
        flipHorizontalRef.current,
        widthPxRef.current,
        heightPxRef.current,
        gridStyleRef.current,
      );
    }

    if (boardCanvas) {
      const scene = boardSceneRef.current;
      if (scene) {
        drawBoard(boardCanvas, scene, {
          cssWidth: stage.clientWidth,
          cssHeight: stage.clientHeight,
          boardWidthPx: widthPxRef.current,
          boardHeightPx: heightPxRef.current,
          pan,
          totalScale,
          viewMode: viewModeRef.current,
          flipHorizontal: flipHorizontalRef.current,
        });
      } else {
        const ctx = boardCanvas.getContext("2d");
        if (ctx) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, boardCanvas.width, boardCanvas.height);
        }
      }
    }

    if (camCanvas) {
      const spotSource = camSpotDiameterSourceRef.current;
      const chains = camChainsRef.current;
      const camOptions = {
        chains,
        viewBox: viewBoxRef.current,
        boardWidthPx: widthPxRef.current,
        boardHeightPx: heightPxRef.current,
        spotDiameterSource: spotSource ?? 0,
        toolDiameterSource: camToolDiameterSourceRef.current,
        // Engrave chains already carry the bottom-side X-mirror (baked at plan
        // time), so render them in the un-mirrored machine frame.
        viewMode: "top" as const,
        flipHorizontal: flipHorizontalRef.current,
        pan,
        totalScale,
        drillMode: camDrillModeRef.current,
      };
      const toolSource = camToolDiameterSourceRef.current;
      const showCam =
        chains.length > 0 &&
        ((spotSource != null && spotSource > 0) || (toolSource != null && toolSource > 0));
      if (showCam && isLiveBurnActive()) {
        let pathIndex = pathIndexRef.current;
        if (!pathIndex) {
          pathIndex = buildEngravePathIndex(chains);
          pathIndexRef.current = pathIndex;
        }
        if (pathIndex) {
          drawCamSimulation(
            camCanvas,
            stage.clientWidth,
            stage.clientHeight,
            camOptions,
            pathIndex,
            Math.max(0, Math.min(1, readLiveProgress())) * pathIndex.totalLength,
            camSimShowHeadRef.current,
          );
          camCanvas.style.visibility = "visible";
        } else {
          const ctx = camCanvas.getContext("2d");
          if (ctx) {
            ctx.clearRect(0, 0, camCanvas.width, camCanvas.height);
          }
          camCanvas.style.visibility = "hidden";
        }
      } else if (showCam && camSimActiveRef.current) {
        const pathIndex = pathIndexRef.current;
        if (pathIndex) {
          drawCamSimulation(
            camCanvas,
            stage.clientWidth,
            stage.clientHeight,
            camOptions,
            pathIndex,
            camSimProgressRef.current * pathIndex.totalLength,
            camSimShowHeadRef.current,
          );
          camCanvas.style.visibility = "visible";
        }
      } else if (
        showCam &&
        camOverlayVisibleRef.current &&
        !isLiveBurnActive() &&
        readLiveProgress() <= 0
      ) {
        drawCamOverlay(camCanvas, stage.clientWidth, stage.clientHeight, camOptions);
        camCanvas.style.visibility = "visible";
      } else {
        const ctx = camCanvas.getContext("2d");
        if (ctx) {
          ctx.clearRect(0, 0, camCanvas.width, camCanvas.height);
        }
        camCanvas.style.visibility = "hidden";
      }
    }

    const headCanvas = headCanvasRef.current;
    if (headCanvas) {
      const marker = headMarkerRef.current;
      const area = workAreaRef.current;
      const zero = workZeroRef.current;
      if (marker || area || zero) {
        drawMachineOverlay(
          headCanvas,
          stage.clientWidth,
          stage.clientHeight,
          {
            viewBox: viewBoxRef.current,
            boardWidthPx: widthPxRef.current,
            boardHeightPx: heightPxRef.current,
            // The machine overlay lives in true machine space. The bottom-view
            // X-mirror is a display aid for reading bottom copper and must not
            // flip the bed/zero/head, so force the un-mirrored ("top") frame.
            viewMode: "top",
            flipHorizontal: flipHorizontalRef.current,
            pan,
            totalScale,
          },
          { workArea: area, workZero: zero, head: marker },
        );
        headCanvas.style.visibility = "visible";
      } else {
        const ctx = headCanvas.getContext("2d");
        if (ctx) {
          ctx.clearRect(0, 0, headCanvas.width, headCanvas.height);
        }
        headCanvas.style.visibility = "hidden";
      }
    }
  }, [isLiveBurnActive, readLiveProgress]);

  const applyCamFrame = useCallback(() => {
    const stage = stageRef.current;
    const camCanvas = camCanvasRef.current;
    if (!stage || !camCanvas || !camSimActiveRef.current) {
      return;
    }

    const pathIndex = pathIndexRef.current;
    const spotSource = camSpotDiameterSourceRef.current;
    const chains = camChainsRef.current;
    if (!pathIndex || spotSource == null || spotSource <= 0 || chains.length === 0) {
      return;
    }

    const progress = camSimProgressRef.current;
    const motion = camSimMotionRef.current;
    const job = camJobRef.current;
    const durationSec = camSimDurationSecRef.current;

    let traveled = progress * pathIndex.totalLength;
    let headOverride: [number, number] | null = null;

    if (motion && job && durationSec > 0) {
      const sample = sampleGcodeSimMotion(motion, progress * durationSec);
      const cutLenMm = gcodeSimCutLengthMm(motion);
      if (cutLenMm > 1e-6) {
        traveled = (sample.cutDistMm / cutLenMm) * pathIndex.totalLength;
      }
      headOverride = jobMmToDisplay(sample.xMm, sample.yMm, job, chains);
    }

    const pan = panRef.current;
    const totalScale = fitScaleRef.current * zoomRef.current;
    drawCamSimulation(
      camCanvas,
      stage.clientWidth,
      stage.clientHeight,
      {
        chains,
        viewBox: viewBoxRef.current,
        boardWidthPx: widthPxRef.current,
        boardHeightPx: heightPxRef.current,
        spotDiameterSource: spotSource,
        toolDiameterSource: camToolDiameterSourceRef.current,
        viewMode: "top" as const,
        flipHorizontal: flipHorizontalRef.current,
        pan,
        totalScale,
        drillMode: camDrillModeRef.current,
        headOverride,
      },
      pathIndex,
      traveled,
      camSimShowHeadRef.current,
    );
    camCanvas.style.visibility = "visible";
  }, []);

  const scheduleViewUpdate = useCallback(() => {
    if (viewRafRef.current != null) {
      return;
    }
    viewRafRef.current = requestAnimationFrame(() => {
      viewRafRef.current = null;
      try {
        applyView();
      } catch (err) {
        console.error("BoardViewer applyView failed:", err);
      }
    });
  }, [applyView]);

  const scheduleStatusUpdate = useCallback((cursor: { x: number; y: number } | null) => {
    pendingCursorRef.current = cursor;
    if (statusRafRef.current != null) {
      return;
    }
    statusRafRef.current = requestAnimationFrame(() => {
      statusRafRef.current = null;
      onStatusChangeRef.current?.({
        cursor: pendingCursorRef.current,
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

    applyView();
    scheduleStatusUpdate(pendingCursorRef.current);
  }, [widthPx, heightPx, applyView, scheduleStatusUpdate]);

  useEffect(() => {
    applyFit();
  }, [widthPx, heightPx, applyFit]);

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
      fitView: applyFit,
      resetView: applyFit,
      resetCamSim,
    });
  }, [applyFit, resetCamSim, onRegisterActions]);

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
      scheduleViewUpdate();
      return;
    }

    const starting = !wasLiveExecutionActiveRef.current;
    wasLiveExecutionActiveRef.current = true;

    const fingerprint = camChainsFingerprint(camChains ?? []);
    if (fingerprint !== camChainsFingerprintRef.current || !pathIndexRef.current) {
      camChainsFingerprintRef.current = fingerprint;
      pathIndexRef.current =
        camChains && camChains.length > 0 ? buildEngravePathIndex(camChains) : null;
    }

    if (starting && (liveExecutionProgressSourceRef.current?.current ?? 0) <= 0) {
      resetCamSimulation(camCanvasRef.current);
    }

    scheduleViewUpdate();
  }, [liveExecutionActive, camChains, scheduleViewUpdate]);

  useEffect(() => {
    if (!liveExecutionTickRef) {
      return;
    }
    liveExecutionTickRef.current = () => {
      scheduleViewUpdate();
    };
    return () => {
      liveExecutionTickRef.current = null;
    };
  }, [liveExecutionTickRef, scheduleViewUpdate]);

  // Imperative live burn — progress lives in refs, so pump the canvas every frame
  // while a run is active instead of relying on React re-renders alone.
  useEffect(() => {
    if (!liveExecutionActive) {
      return;
    }

    let raf = 0;
    const pump = () => {
      try {
        applyView();
      } catch (err) {
        console.error("BoardViewer live pump failed:", err);
      }

      if (
        liveExecutionActiveRef.current ||
        liveExecutionStreamingSourceRef.current?.current === true ||
        readLiveProgress() > 0
      ) {
        raf = requestAnimationFrame(pump);
      }
    };

    raf = requestAnimationFrame(pump);
    return () => cancelAnimationFrame(raf);
  }, [liveExecutionActive, applyView, readLiveProgress]);

  useEffect(() => {
    if (camSimActive && camChains && camChains.length > 0) {
      pathIndexRef.current = buildEngravePathIndex(camChains);
      gcodeSegHintRef.current = 0;
      lastGcodeLineRef.current = -1;
    }
  }, [camSimActive, camChains]);

  useEffect(() => {
    resetCamSimulation(camCanvasRef.current);
    if (camSimActive) {
      camSimProgressRef.current = camSimProgress;
      gcodeSegHintRef.current = 0;
      lastGcodeLineRef.current = -1;
    }
  }, [camSimActive]);

  useEffect(() => {
    applyView();
  }, [
    boardScene,
    viewBoxMm,
    stepMm,
    gridStyle,
    flipHorizontal,
    camChains,
    camOverlayVisible,
    camSimActive,
    liveExecutionActive,
    camSpotDiameterSource,
    camToolDiameterSource,
    camDrillMode,
    headMarkerSource,
    workAreaSource,
    workZeroSource,
    viewMode,
    applyView,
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

    const observer = new ResizeObserver(() => {
      scheduleViewUpdate();
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, [scheduleViewUpdate]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) {
      return;
    }

    function onWheel(event: WheelEvent) {
      event.preventDefault();
      event.stopPropagation();

      const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
      const rect = stage!.getBoundingClientRect();
      const localX = event.clientX - rect.left;
      const localY = event.clientY - rect.top;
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

      scheduleViewUpdate();
      scheduleStatusUpdate(pendingCursorRef.current);
    };

    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [scheduleViewUpdate, scheduleStatusUpdate]);

  useEffect(() => {
    return () => {
      if (viewRafRef.current != null) {
        cancelAnimationFrame(viewRafRef.current);
      }
      if (statusRafRef.current != null) {
        cancelAnimationFrame(statusRafRef.current);
      }
    };
  }, []);

  const handlePointerDown = useCallback((event: React.PointerEvent) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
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

      if (!draggingRef.current) {
        return;
      }

      const start = dragStartRef.current;
      panRef.current = {
        x: start.panX + (event.clientX - start.x),
        y: start.panY + (event.clientY - start.y),
      };
      scheduleViewUpdate();
    },
    [scheduleViewUpdate, scheduleStatusUpdate],
  );

  const handlePointerUp = useCallback((event: React.PointerEvent) => {
    event.currentTarget.releasePointerCapture(event.pointerId);
    draggingRef.current = false;
    stageRef.current?.classList.remove("dragging");
  }, []);

  const handlePointerLeave = useCallback(() => {
    scheduleStatusUpdate(null);
  }, [scheduleStatusUpdate]);

  return (
    <section className="viewer-shell">
      <div
        ref={stageRef}
        className="viewer-stage"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerLeave}
      >
        <canvas ref={gridCanvasRef} className="viewer-stage-grid" aria-hidden />
        <canvas ref={boardCanvasRef} className="viewer-stage-board" aria-hidden />
        <canvas ref={camCanvasRef} className="viewer-stage-cam" aria-hidden />
        <canvas ref={headCanvasRef} className="viewer-stage-head" aria-hidden />
      </div>
    </section>
  );
}

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
}

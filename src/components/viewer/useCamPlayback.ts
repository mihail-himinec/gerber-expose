import { useCallback, useEffect, useRef } from "react";

import { buildEngravePathIndex, pointAtDistance, type EngravePathIndex } from "../../lib/viewer/camEngravePath";
import { drawCamSimulation, resetCamSimulation } from "../../lib/viewer/camSimulation";
import { gcodeSimCutLengthMm, jobMmToDisplay, loopPassProgress } from "../../lib/viewer/jobDisplayMap";
import { jobMmAtStreamLine } from "../../lib/cam/gcodeSimMap";
import { sampleGcodeSimMotion } from "../../lib/cam/gcodeSimTiming";
import type { ViewerRefs } from "./useViewerRefs";
import type { ResolvedViewerProps } from "./viewerTypes";
import {
  BOARD_SPACE_SCALE,
  CAM_BOARD_PAD_PX,
  camChainsFingerprint,
  isHoleJobChains,
} from "./viewerUtils";

/** Live-burn state helpers shared by playback, camera and paint. */
export function useLiveBurnHelpers(refs: ViewerRefs) {
  const {
    liveExecutionProgressSourceRef,
    liveExecutionActiveRef,
    liveExecutionStreamingSourceRef,
    liveExecutionSentSourceRef,
    camDrillModeRef,
    camJobRef,
    camChainsRef,
    gcodeSimMapRefProp,
    sourceUnitsRef,
  } = refs;

  const readLiveProgress = useCallback((): number => {
    return liveExecutionProgressSourceRef.current?.current ?? 0;
  }, [liveExecutionProgressSourceRef]);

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
    [
      camDrillModeRef,
      liveExecutionSentSourceRef,
      camJobRef,
      camChainsRef,
      gcodeSimMapRefProp,
      sourceUnitsRef,
    ],
  );

  const isLiveBurnActive = useCallback((): boolean => {
    return (
      liveExecutionActiveRef.current ||
      liveExecutionStreamingSourceRef.current?.current === true ||
      readLiveProgress() > 0
    );
  }, [readLiveProgress, liveExecutionActiveRef, liveExecutionStreamingSourceRef]);

  return { readLiveProgress, resolveLiveHeadOverride, isLiveBurnActive };
}

interface UseCamPlaybackOptions {
  scheduleViewUpdate: (fullRedraw?: boolean) => void;
}

/** Path index, preview sim RAF loop, live burn trail wiring and hole-job logic. */
export function useCamPlayback(
  refs: ViewerRefs,
  p: ResolvedViewerProps,
  { scheduleViewUpdate }: UseCamPlaybackOptions,
) {
  const {
    camCanvasRef,
    fitScaleRef,
    zoomRef,
    viewBoxRef,
    widthPxRef,
    heightPxRef,
    camSpotDiameterSourceRef,
    camToolDiameterSourceRef,
    camDrillModeRef,
    camChainsRef,
    camSimActiveRef,
    liveExecutionProgressSourceRef,
    camSimPlayingRef,
    camSimProgressRef,
    camSimSpeedRef,
    camSimFeedRateRef,
    camSimLengthMmRef,
    camSimDurationSecRef,
    camSimMotionRef,
    camJobRef,
    sourceUnitsRef,
    camSimShowHeadRef,
    pathHeadRef,
    onCamSimCompleteRef,
    camSimUiRefProp,
    gcodeSimMapRefProp,
    pathIndexRef,
    holeJobRef,
    lastLivePaintRef,
    redrawHeadLayerRef,
    redrawCamLayerRef,
  } = refs;
  const { camChains, camSimActive, camSimPlaying, camSimProgress } = p;
  const { camSimLengthMm, camSimDurationSec, liveExecutionActive, liveExecutionTickRef } = p;

  const camChainsFingerprintRef = useRef("");
  const wasLiveExecutionActiveRef = useRef(false);
  const gcodeSegHintRef = useRef(0);
  const lastGcodeLineRef = useRef(-1);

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
        viewMode: "top",
        flipHorizontal: false,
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
    redrawHeadLayerRef.current?.();
  }, [
    camCanvasRef,
    camSimActiveRef,
    pathIndexRef,
    camSpotDiameterSourceRef,
    camToolDiameterSourceRef,
    camChainsRef,
    widthPxRef,
    heightPxRef,
    camSimProgressRef,
    camSimMotionRef,
    camJobRef,
    camSimDurationSecRef,
    fitScaleRef,
    zoomRef,
    holeJobRef,
    camSimLengthMmRef,
    sourceUnitsRef,
    camSimFeedRateRef,
    pathHeadRef,
    viewBoxRef,
    camDrillModeRef,
    camSimShowHeadRef,
    redrawHeadLayerRef,
  ]);

  const resetCamSim = useCallback(() => {
    camSimProgressRef.current = 0;
    gcodeSegHintRef.current = 0;
    lastGcodeLineRef.current = -1;
    if (camSimActiveRef.current) {
      resetCamSimulation(camCanvasRef.current);
      applyCamFrame();
    }
  }, [applyCamFrame, camSimProgressRef, camSimActiveRef, camCanvasRef]);

  useEffect(() => {
    if (camSimPlayingRef.current) {
      return;
    }
    camSimProgressRef.current = camSimProgress;
    if (!camSimActiveRef.current) {
      return;
    }
    applyCamFrame();
  }, [camSimProgress, applyCamFrame, camSimPlayingRef, camSimProgressRef, camSimActiveRef]);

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
  }, [
    liveExecutionActive,
    camChains,
    scheduleViewUpdate,
    camCanvasRef,
    pathIndexRef,
    holeJobRef,
    liveExecutionProgressSourceRef,
    lastLivePaintRef,
  ]);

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
        redrawCamLayerRef.current?.();
      };
      raf = requestAnimationFrame(run);
    };
    return () => {
      liveExecutionTickRef.current = null;
      if (raf) {
        cancelAnimationFrame(raf);
      }
    };
  }, [liveExecutionTickRef, redrawCamLayerRef]);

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
  }, [camSimActive, camChains, pathIndexRef, holeJobRef]);

  useEffect(() => {
    resetCamSimulation(camCanvasRef.current);
    if (camSimActive) {
      camSimProgressRef.current = camSimProgress;
      gcodeSegHintRef.current = 0;
      lastGcodeLineRef.current = -1;
    } else {
      pathHeadRef.current = null;
      redrawHeadLayerRef.current?.();
    }
  }, [camSimActive, camCanvasRef, camSimProgressRef, pathHeadRef, redrawHeadLayerRef]);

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

  return { resetCamSim };
}

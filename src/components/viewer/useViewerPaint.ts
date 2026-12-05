import { useCallback, useEffect } from "react";

import { buildEngravePathIndex, type EngravePathIndex } from "../../lib/viewer/camEngravePath";
import { drawCamOverlay, drawMachineOverlay } from "../../lib/viewer/camCanvas";
import { drawCamSimulation } from "../../lib/viewer/camSimulation";
import { engraveProgressAtLineCount } from "../../lib/cam/gcodeSimMap";
import { drawBoard } from "../../lib/viewer/boardRenderer";
import { drawViewerGrid } from "../../lib/viewer/gridCanvas";
import type { ViewerRefs } from "./useViewerRefs";
import type { ResolvedViewerProps } from "./viewerTypes";
import {
  BOARD_SPACE_PAN,
  BOARD_SPACE_SCALE,
  CAM_BOARD_PAD_PX,
  MACHINE_OVERLAY_PAD_PX,
  isHoleJobChains,
} from "./viewerUtils";

interface UseViewerPaintOptions {
  stepMm: number;
  viewBoxMm: ResolvedViewerProps["viewBox"];
  syncContentTransform: () => void;
  isLiveBurnActive: () => boolean;
  readLiveProgress: () => number;
  resolveLiveHeadOverride: (pathIndex: EngravePathIndex, traveled: number) => [number, number] | null;
}

/** Canvas layer painters plus the effects that repaint them when inputs change. */
export function useViewerPaint(
  refs: ViewerRefs,
  p: ResolvedViewerProps,
  {
    stepMm,
    viewBoxMm,
    syncContentTransform,
    isLiveBurnActive,
    readLiveProgress,
    resolveLiveHeadOverride,
  }: UseViewerPaintOptions,
) {
  const {
    stageRef,
    gridCanvasRef,
    bedCanvasRef,
    boardCanvasRef,
    camCanvasRef,
    headCanvasRef,
    boardSceneRef,
    fitScaleRef,
    panRef,
    zoomRef,
    viewBoxRef,
    viewBoxMmRef,
    stepMmRef,
    gridStyleRef,
    widthPxRef,
    heightPxRef,
    camSpotDiameterSourceRef,
    camToolDiameterSourceRef,
    camDrillModeRef,
    camChainsRef,
    camMeshRef,
    camOverlayVisibleRef,
    camSimActiveRef,
    liveExecutionSentSourceRef,
    camSimProgressRef,
    viewModeRef,
    flipHorizontalRef,
    headMarkerRef,
    workAreaRef,
    workZeroRef,
    camSimShowHeadRef,
    pathHeadRef,
    gcodeSimMapRefProp,
    pathIndexRef,
    holeJobRef,
    lastLivePaintRef,
    redrawHeadLayerRef,
    redrawCamLayerRef,
    applyFullViewRef,
    applyPanViewRef,
  } = refs;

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
  }, [
    stageRef,
    gridCanvasRef,
    panRef,
    fitScaleRef,
    zoomRef,
    viewBoxMmRef,
    stepMmRef,
    widthPxRef,
    heightPxRef,
    gridStyleRef,
  ]);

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
      mesh: camMeshRef.current,
      viewBox: viewBoxRef.current,
      boardWidthPx: boardW,
      boardHeightPx: boardH,
      spotDiameterSource: spotSource ?? 0,
      toolDiameterSource: camToolDiameterSourceRef.current,
      // Flip lives on the CSS content transform. CAM bitmaps stay top-oriented.
      viewMode: "top" as const,
      flipHorizontal: false,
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
  }, [
    isLiveBurnActive,
    readLiveProgress,
    resolveLiveHeadOverride,
    camCanvasRef,
    widthPxRef,
    heightPxRef,
    camSpotDiameterSourceRef,
    camChainsRef,
    fitScaleRef,
    zoomRef,
    camMeshRef,
    viewBoxRef,
    camToolDiameterSourceRef,
    camDrillModeRef,
    pathIndexRef,
    holeJobRef,
    liveExecutionSentSourceRef,
    gcodeSimMapRefProp,
    lastLivePaintRef,
    pathHeadRef,
    camSimShowHeadRef,
    redrawHeadLayerRef,
    camSimActiveRef,
    camSimProgressRef,
    camOverlayVisibleRef,
  ]);

  redrawCamLayerRef.current = redrawCamLayer;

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
    const bedOpts = {
      viewBox: viewBoxRef.current,
      boardWidthPx: boardW,
      boardHeightPx: boardH,
      // Bed stays in absolute machine coords (not CSS-mirrored with the board).
      viewMode: "top" as const,
      flipHorizontal: false,
      pan: { x: pan.x + pad, y: pan.y + pad },
      totalScale,
      cssScale: 1,
      toolDiameterSource: camDrillModeRef.current
        ? camToolDiameterSourceRef.current
        : undefined,
    };
    // Head / work-zero follow the same bottom⊕flip mirror as board+CAM artwork.
    const markerOpts = {
      ...bedOpts,
      viewMode: viewModeRef.current,
      flipHorizontal: flipHorizontalRef.current,
    };

    if (bedCanvas) {
      if (area) {
        drawMachineOverlay(bedCanvas, cssW, cssH, bedOpts, { workArea: area }, "bed");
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
        markerOpts,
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
  }, [
    isLiveBurnActive,
    stageRef,
    headCanvasRef,
    bedCanvasRef,
    widthPxRef,
    heightPxRef,
    pathHeadRef,
    headMarkerRef,
    camSimShowHeadRef,
    workAreaRef,
    workZeroRef,
    panRef,
    fitScaleRef,
    zoomRef,
    viewBoxRef,
    camDrillModeRef,
    camToolDiameterSourceRef,
    viewModeRef,
    flipHorizontalRef,
  ]);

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
        // Flip is CSS on the content wrapper; the bitmap stays top-oriented.
        viewMode: "top",
        flipHorizontal: false,
      });
      return;
    }

    const ctx = boardCanvas.getContext("2d");
    if (ctx) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, boardCanvas.width, boardCanvas.height);
    }
  }, [boardCanvasRef, widthPxRef, heightPxRef, boardSceneRef]);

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

  applyFullViewRef.current = applyFullView;
  applyPanViewRef.current = applyPanView;

  const { boardScene, gridStyle, viewMode, flipHorizontal } = p;
  const { camChains, camOverlayVisible, camSimActive, camSpotDiameterSource } = p;
  const { camToolDiameterSource, camDrillMode, liveExecutionActive } = p;
  const { headMarkerSource, workAreaSource, workZeroSource } = p;

  useEffect(() => {
    syncContentTransform();
    redrawGridLayer();
  }, [stepMm, gridStyle, syncContentTransform, redrawGridLayer]);

  useEffect(() => {
    redrawBoardLayer();
  }, [boardScene, viewBoxMm, redrawBoardLayer]);

  useEffect(() => {
    // Flip / bottom mirror is CSS on board+CAM; restroke head/zero to match.
    syncContentTransform();
    redrawHeadLayer();
  }, [viewMode, flipHorizontal, syncContentTransform, redrawHeadLayer]);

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

  return { redrawGridLayer, redrawBoardLayer, redrawCamLayer, redrawHeadLayer, applyPanView, applyFullView };
}

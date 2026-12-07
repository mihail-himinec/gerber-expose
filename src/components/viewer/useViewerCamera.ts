import { useCallback, useEffect, useRef, useState } from "react";

import { boardPxPerMm, boardPxToMm } from "../../lib/viewer/displayScale";
import type { BoardScene } from "../../lib/viewer/boardScene";
import {
  angleDegrees,
  type MeasureOverlayModel,
  type MeasurePt,
} from "./ViewerMeasureOverlay";
import type { ViewerRefs } from "./useViewerRefs";
import { clampZoom } from "./viewerUtils";

interface UseViewerCameraOptions {
  boardScene: BoardScene | null;
  widthPx: number;
  heightPx: number;
  isLiveBurnActive: () => boolean;
  viewerTool: string;
}

type MeasureDraft =
  | { kind: "distance"; a: MeasurePt; b: MeasurePt; locked: boolean }
  | { kind: "angle"; a: MeasurePt; vertex: MeasurePt | null; b: MeasurePt; locked: boolean };

function isMeasureTool(tool: string): boolean {
  return tool === "measure-distance" || tool === "measure-angle";
}

/** Pan / zoom / fit, content CSS transform, pointer handlers and the status cursor. */
export function useViewerCamera(
  refs: ViewerRefs,
  { boardScene, widthPx, heightPx, isLiveBurnActive, viewerTool }: UseViewerCameraOptions,
) {
  const {
    stageRef,
    contentRef,
    fitScaleRef,
    panRef,
    zoomRef,
    widthPxRef,
    heightPxRef,
    viewBoxMmRef,
    viewModeRef,
    flipHorizontalRef,
    placementActiveRef,
    placeXRef,
    placeYRef,
    onPlacementChangeRef,
    onPlacementCommitRef,
    onStatusChangeRef,
    viewerToolRef,
    camDrillModeRef,
    camSimActiveRef,
    applyFullViewRef,
    applyPanViewRef,
    redrawHeadLayerRef,
    redrawCamLayerRef,
  } = refs;

  const draggingRef = useRef(false);
  const placingRef = useRef(false);
  const spacePanRef = useRef(false);
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const placeStartRef = useRef({ x: 0, y: 0, placeX: 0, placeY: 0 });
  const measureRef = useRef<MeasureDraft | null>(null);
  const suppressClickRef = useRef(false);

  const viewRafRef = useRef<number | null>(null);
  const statusRafRef = useRef<number | null>(null);
  const pendingCursorRef = useRef<{ x: number; y: number } | null>(null);
  const pendingMeasureMmRef = useRef<number | null>(null);
  const pendingMeasureAngleRef = useRef<number | null>(null);
  const viewPassRef = useRef<"pan" | "full">("pan");
  const [measureOverlay, setMeasureOverlay] = useState<MeasureOverlayModel | null>(null);

  const contentMirrorsX = useCallback((): boolean => {
    return (viewModeRef.current === "bottom") !== flipHorizontalRef.current;
  }, [viewModeRef, flipHorizontalRef]);

  const syncContentTransform = useCallback(() => {
    const content = contentRef.current;
    if (!content) {
      return;
    }
    const pan = panRef.current;
    const totalScale = fitScaleRef.current * zoomRef.current;
    // Mirror about the board's left edge in board pixels (origin is 0,0), then
    // pan/zoom. Flip and bottom view share this CSS plane — board and CAM stay
    // painted in the top orientation and are not restroked.
    if (contentMirrorsX()) {
      const boardW = widthPxRef.current;
      content.style.transform =
        `translate(${pan.x}px, ${pan.y}px) scale(${totalScale}) translate(${boardW}px, 0) scale(-1, 1)`;
    } else {
      content.style.transform = `translate(${pan.x}px, ${pan.y}px) scale(${totalScale})`;
    }
  }, [contentMirrorsX, contentRef, panRef, fitScaleRef, zoomRef, widthPxRef]);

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
          applyFullViewRef.current?.();
        } else {
          applyPanViewRef.current?.();
        }
      } catch (err) {
        console.error("BoardViewer view update failed:", err);
      }
    });
  }, [applyFullViewRef, applyPanViewRef]);

  const syncPendingMeasure = useCallback(() => {
    const draft = measureRef.current;
    if (!draft) {
      pendingMeasureMmRef.current = null;
      pendingMeasureAngleRef.current = null;
      return;
    }
    if (draft.kind === "distance") {
      pendingMeasureMmRef.current = Math.hypot(draft.b.x - draft.a.x, draft.b.y - draft.a.y);
      pendingMeasureAngleRef.current = null;
      return;
    }
    pendingMeasureMmRef.current = null;
    pendingMeasureAngleRef.current =
      draft.vertex != null ? angleDegrees(draft.a, draft.vertex, draft.b) : null;
  }, []);

  const scheduleStatusUpdate = useCallback((cursor: { x: number; y: number } | null) => {
    pendingCursorRef.current = cursor;
    syncPendingMeasure();
    if (statusRafRef.current != null) {
      return;
    }
    statusRafRef.current = requestAnimationFrame(() => {
      statusRafRef.current = null;
      onStatusChangeRef.current?.({
        cursor: pendingCursorRef.current,
        // Relative to fit (100% = fitted). Wheel zoom changes this; pan does not.
        zoom: zoomRef.current * 100,
        measureMm: pendingMeasureMmRef.current,
        measureAngleDeg: pendingMeasureAngleRef.current,
      });
    });
  }, [onStatusChangeRef, zoomRef, syncPendingMeasure]);

  const boardMmToStage = useCallback(
    (xMm: number, yMm: number): { x: number; y: number } => {
      const scale = fitScaleRef.current * zoomRef.current;
      const viewBoxMm = viewBoxMmRef.current;
      const pxPerMm = boardPxPerMm(viewBoxMm, widthPxRef.current, heightPxRef.current);
      let boardX = (xMm - viewBoxMm[0]) * pxPerMm;
      const boardY = (yMm - viewBoxMm[1]) * pxPerMm;
      if (contentMirrorsX()) {
        boardX = widthPxRef.current - boardX;
      }
      return {
        x: panRef.current.x + boardX * scale,
        y: panRef.current.y + boardY * scale,
      };
    },
    [contentMirrorsX, fitScaleRef, zoomRef, viewBoxMmRef, widthPxRef, heightPxRef, panRef],
  );

  const publishMeasureOverlay = useCallback(() => {
    const draft = measureRef.current;
    if (!draft) {
      setMeasureOverlay(null);
      return;
    }
    if (draft.kind === "distance") {
      const a = boardMmToStage(draft.a.x, draft.a.y);
      const b = boardMmToStage(draft.b.x, draft.b.y);
      setMeasureOverlay({
        kind: "distance",
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        distanceMm: Math.hypot(draft.b.x - draft.a.x, draft.b.y - draft.a.y),
        locked: draft.locked,
      });
      return;
    }
    const a = boardMmToStage(draft.a.x, draft.a.y);
    const b = boardMmToStage(draft.b.x, draft.b.y);
    const v = draft.vertex ? boardMmToStage(draft.vertex.x, draft.vertex.y) : null;
    setMeasureOverlay({
      kind: "angle",
      ax: a.x,
      ay: a.y,
      vx: v?.x ?? null,
      vy: v?.y ?? null,
      bx: b.x,
      by: b.y,
      angleDeg: draft.vertex ? angleDegrees(draft.a, draft.vertex, draft.b) : null,
      locked: draft.locked,
    });
  }, [boardMmToStage]);

  const clearMeasure = useCallback(() => {
    measureRef.current = null;
    setMeasureOverlay(null);
    pendingMeasureMmRef.current = null;
    pendingMeasureAngleRef.current = null;
    scheduleStatusUpdate(pendingCursorRef.current);
  }, [scheduleStatusUpdate]);

  const clientToBoardMm = useCallback(
    (clientX: number, clientY: number): { x: number; y: number; boardX: number; boardY: number } | null => {
      const stage = stageRef.current;
      if (!stage) {
        return null;
      }
      const scale = fitScaleRef.current * zoomRef.current;
      const rect = stage.getBoundingClientRect();
      const localX = (clientX - rect.left - panRef.current.x) / scale;
      const localY = (clientY - rect.top - panRef.current.y) / scale;
      const mirrors = contentMirrorsX();
      const boardX = mirrors ? widthPxRef.current - localX : localX;
      const viewBoxMm = viewBoxMmRef.current;
      const pxPerMm = boardPxPerMm(viewBoxMm, widthPxRef.current, heightPxRef.current);
      return {
        boardX,
        boardY: localY,
        x: viewBoxMm[0] + boardPxToMm(boardX, pxPerMm),
        y: viewBoxMm[1] + boardPxToMm(localY, pxPerMm),
      };
    },
    [contentMirrorsX, stageRef, fitScaleRef, zoomRef, panRef, widthPxRef, heightPxRef, viewBoxMmRef],
  );

  const canLmbPan = useCallback((): boolean => {
    return viewerToolRef.current === "pan" || spacePanRef.current;
  }, [viewerToolRef]);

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

    applyFullViewRef.current?.();
    publishMeasureOverlay();
    scheduleStatusUpdate(pendingCursorRef.current);
  }, [
    widthPx,
    heightPx,
    scheduleStatusUpdate,
    publishMeasureOverlay,
    stageRef,
    fitScaleRef,
    zoomRef,
    panRef,
    applyFullViewRef,
  ]);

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
        applyFullViewRef.current?.();
      });
    });
    observer.observe(stage);
    return () => {
      if (resizeRaf != null) {
        cancelAnimationFrame(resizeRaf);
      }
      observer.disconnect();
    };
  }, [stageRef, applyFullViewRef]);

  const endDrag = useCallback(() => {
    const wasPlacing = placingRef.current;
    draggingRef.current = false;
    placingRef.current = false;
    stageRef.current?.classList.remove("dragging");
    stageRef.current?.classList.remove("placing");
    if (wasPlacing) {
      onPlacementCommitRef.current?.();
    }
  }, [stageRef, onPlacementCommitRef]);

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
      publishMeasureOverlay();
      // The board bitmap and the toolpath paths stay as they are. Zoom is the CSS
      // scale on the stage content, same as pan. Grid and the machine head live
      // in screen space, so they are redrawn. Drill rings are a screen-pixel
      // stroke on the retained paths; a hatch stroke is already in board pixels.
      redrawHeadLayerRef.current?.();
      if (camDrillModeRef.current && !camSimActiveRef.current && !isLiveBurnActive()) {
        redrawCamLayerRef.current?.();
      }
      scheduleViewUpdate();
      scheduleStatusUpdate(pendingCursorRef.current);
    },
    [
      isLiveBurnActive,
      scheduleViewUpdate,
      scheduleStatusUpdate,
      syncContentTransform,
      publishMeasureOverlay,
      stageRef,
      fitScaleRef,
      zoomRef,
      panRef,
      camDrillModeRef,
      camSimActiveRef,
      redrawHeadLayerRef,
      redrawCamLayerRef,
    ],
  );

  // Space temporarily pans without leaving measure.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }
      if (event.code === "Space" && !event.repeat) {
        spacePanRef.current = true;
        stageRef.current?.classList.add("viewer-stage--space-pan");
      }
      if (event.key === "Escape") {
        clearMeasure();
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") {
        spacePanRef.current = false;
        stageRef.current?.classList.remove("viewer-stage--space-pan");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      spacePanRef.current = false;
    };
  }, [clearMeasure, stageRef]);

  // Fresh measurement when switching tools or loading another board.
  useEffect(() => {
    clearMeasure();
  }, [viewerTool, boardScene, clearMeasure]);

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
  }, [zoomAtScreenPoint, stageRef]);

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
    suppressClickRef.current = false;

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

    // Middle mouse or pan tool / Space always drag-pans.
    if (event.button === 1 || canLmbPan()) {
      placingRef.current = false;
      draggingRef.current = true;
      stageRef.current?.classList.add("dragging");
      dragStartRef.current = {
        x: event.clientX,
        y: event.clientY,
        panX: panRef.current.x,
        panY: panRef.current.y,
      };
      return;
    }

    placingRef.current = false;
    draggingRef.current = false;
  }, [canLmbPan, placementActiveRef, placeXRef, placeYRef, stageRef, panRef]);

  const handlePointerMove = useCallback(
    (event: React.PointerEvent) => {
      const stage = stageRef.current;
      if (!stage) {
        return;
      }

      const hit = clientToBoardMm(event.clientX, event.clientY);
      if (hit) {
        const draft = measureRef.current;
        if (draft && !draft.locked && isMeasureTool(viewerToolRef.current)) {
          if (draft.kind === "distance") {
            draft.b = { x: hit.x, y: hit.y };
            publishMeasureOverlay();
          } else if (draft.vertex) {
            draft.b = { x: hit.x, y: hit.y };
            publishMeasureOverlay();
          }
        }
        scheduleStatusUpdate({ x: hit.x, y: hit.y });
      }

      if (placingRef.current) {
        const scale = fitScaleRef.current * zoomRef.current;
        const viewBoxMm = viewBoxMmRef.current;
        const pxPerMm = boardPxPerMm(viewBoxMm, widthPxRef.current, heightPxRef.current);
        const mirrors = contentMirrorsX();
        const start = placeStartRef.current;
        const mmPerPx = 1 / (scale * pxPerMm);
        // Keep screen-space drag direction when the board content is CSS-mirrored.
        const dPlaceX = (event.clientX - start.x) * mmPerPx * (mirrors ? -1 : 1);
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
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (Math.hypot(dx, dy) > 3) {
        suppressClickRef.current = true;
      }
      panRef.current = {
        x: start.panX + dx,
        y: start.panY + dy,
      };
      syncContentTransform();
      publishMeasureOverlay();
      // Redraw bed/zero immediately so they track pan without waiting for the next frame.
      redrawHeadLayerRef.current?.();
      scheduleViewUpdate();
    },
    [
      clientToBoardMm,
      contentMirrorsX,
      scheduleViewUpdate,
      scheduleStatusUpdate,
      syncContentTransform,
      publishMeasureOverlay,
      stageRef,
      fitScaleRef,
      zoomRef,
      panRef,
      widthPxRef,
      heightPxRef,
      viewBoxMmRef,
      placeXRef,
      placeYRef,
      onPlacementChangeRef,
      redrawHeadLayerRef,
      viewerToolRef,
    ],
  );

  const handleToolClick = useCallback(
    (clientX: number, clientY: number) => {
      const tool = viewerToolRef.current;
      const hit = clientToBoardMm(clientX, clientY);
      if (!hit) {
        return;
      }
      const pt = { x: hit.x, y: hit.y };

      if (tool === "measure-distance") {
        const draft = measureRef.current;
        if (!draft || draft.kind !== "distance" || draft.locked) {
          measureRef.current = { kind: "distance", a: pt, b: pt, locked: false };
        } else {
          draft.b = pt;
          draft.locked = true;
        }
        publishMeasureOverlay();
        scheduleStatusUpdate(pt);
        return;
      }

      if (tool === "measure-angle") {
        const draft = measureRef.current;
        if (!draft || draft.kind !== "angle" || draft.locked) {
          measureRef.current = { kind: "angle", a: pt, vertex: null, b: pt, locked: false };
        } else if (!draft.vertex) {
          draft.vertex = pt;
          draft.b = pt;
        } else {
          draft.b = pt;
          draft.locked = true;
        }
        publishMeasureOverlay();
        scheduleStatusUpdate(pt);
      }
    },
    [clientToBoardMm, viewerToolRef, publishMeasureOverlay, scheduleStatusUpdate],
  );

  const handlePointerUp = useCallback(
    (event: React.PointerEvent) => {
      const wasDragging = draggingRef.current;
      const wasPlacing = placingRef.current;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      endDrag();
      if (
        event.button === 0 &&
        !wasPlacing &&
        !wasDragging &&
        !suppressClickRef.current &&
        isMeasureTool(viewerToolRef.current)
      ) {
        handleToolClick(event.clientX, event.clientY);
      }
    },
    [endDrag, handleToolClick, viewerToolRef],
  );

  const handlePointerCancel = useCallback(
    (event: React.PointerEvent) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      endDrag();
    },
    [endDrag],
  );

  const handlePointerLeave = useCallback(() => {
    scheduleStatusUpdate(null);
  }, [scheduleStatusUpdate]);

  return {
    applyFitRef,
    contentMirrorsX,
    syncContentTransform,
    scheduleViewUpdate,
    scheduleStatusUpdate,
    measureOverlay,
    clearMeasure,
    pointerHandlers: {
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: handlePointerUp,
      onPointerCancel: handlePointerCancel,
      onPointerLeave: handlePointerLeave,
    },
  };
}

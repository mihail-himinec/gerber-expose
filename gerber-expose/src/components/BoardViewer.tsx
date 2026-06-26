import { memo, useCallback, useEffect, useMemo, useRef } from "react";

import { boardPixelSize, pxToMm } from "../lib/viewer/displayScale";
import { viewBoxToMm } from "../lib/gerber/sourceUnits";
import type { SourceUnits } from "../lib/gerber/sourceUnits";
import { drawViewerGrid } from "../lib/viewer/gridCanvas";
import { toMm, type DisplayUnit } from "../lib/viewer/units";

export interface ViewerActions {
  fitView: () => void;
  resetView: () => void;
}

interface BoardViewerProps {
  boardSvg: string;
  hatchOverlay?: string;
  viewBox: [number, number, number, number];
  sourceUnits: SourceUnits;
  unit: DisplayUnit;
  gridStep: number;
  flipHorizontal?: boolean;
  onStatusChange?: (status: { cursor: { x: number; y: number } | null; zoom: number }) => void;
  onRegisterActions?: (actions: ViewerActions) => void;
}

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;

const BoardSvgLayer = memo(function BoardSvgLayer({ svg }: { svg: string }) {
  return <div className="viewer-board" dangerouslySetInnerHTML={{ __html: svg }} />;
});

const HatchOverlayLayer = memo(function HatchOverlayLayer({ svg }: { svg: string }) {
  return (
    <div
      className="viewer-overlay viewer-overlay--hatch"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
});

export function BoardViewer({
  boardSvg,
  hatchOverlay,
  viewBox,
  sourceUnits,
  unit,
  gridStep,
  flipHorizontal = false,
  onStatusChange,
  onRegisterActions,
}: BoardViewerProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const gridCanvasRef = useRef<HTMLCanvasElement>(null);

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

  const viewBoxMmRef = useRef(viewBoxMm);
  const stepMmRef = useRef(stepMm);
  const widthPxRef = useRef(widthPx);
  const flipHorizontalRef = useRef(flipHorizontal);
  viewBoxMmRef.current = viewBoxMm;
  stepMmRef.current = stepMm;
  widthPxRef.current = widthPx;
  flipHorizontalRef.current = flipHorizontal;

  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;

  const applyView = useCallback(() => {
    const stage = stageRef.current;
    const content = contentRef.current;
    const canvas = gridCanvasRef.current;
    if (!stage || !content) {
      return;
    }

    const pan = panRef.current;
    const totalScale = fitScaleRef.current * zoomRef.current;

    content.style.transform = `translate(${pan.x}px, ${pan.y}px) scale(${totalScale})`;

    if (canvas) {
      drawViewerGrid(
        canvas,
        stage.clientWidth,
        stage.clientHeight,
        pan,
        totalScale,
        viewBoxMmRef.current,
        stepMmRef.current,
        flipHorizontalRef.current,
        widthPxRef.current,
      );
    }
  }, []);

  const scheduleViewUpdate = useCallback(() => {
    if (viewRafRef.current != null) {
      return;
    }
    viewRafRef.current = requestAnimationFrame(() => {
      viewRafRef.current = null;
      applyView();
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
  }, [boardSvg, applyFit]);

  useEffect(() => {
    onRegisterActions?.({
      fitView: applyFit,
      resetView: applyFit,
    });
  }, [applyFit, onRegisterActions]);

  useEffect(() => {
    applyView();
  }, [viewBoxMm, stepMm, flipHorizontal, applyView]);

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
    }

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
        <div
          ref={contentRef}
          className="viewer-content"
          style={{ width: widthPx, height: heightPx }}
        >
          <div className={flipHorizontal ? "viewer-content__mirror" : undefined}>
            <div className="viewer-layers-stack">
              <BoardSvgLayer svg={boardSvg} />
              {hatchOverlay ? <HatchOverlayLayer key="hatch-overlay" svg={hatchOverlay} /> : null}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
}

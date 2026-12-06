import { useEffect } from "react";

import { usePanelPref } from "../lib/ui/panelPrefs";
import { useCamPlayback, useLiveBurnHelpers } from "./viewer/useCamPlayback";
import { useViewerCamera } from "./viewer/useViewerCamera";
import { useViewerPaint } from "./viewer/useViewerPaint";
import { useViewerRefs } from "./viewer/useViewerRefs";
import { BoardViewer3D } from "./viewer/BoardViewer3D";
import type { BoardViewerProps } from "./viewer/viewerTypes";
import { CAM_BOARD_PAD_PX, resolveViewerProps } from "./viewer/viewerUtils";

export type { ViewerActions } from "./viewer/viewerTypes";

function BoardViewer2D(props: BoardViewerProps) {
  const p = resolveViewerProps(props);
  const { widthPx, heightPx, viewBoxMm, stepMm, refs } = useViewerRefs(p);

  const { readLiveProgress, resolveLiveHeadOverride, isLiveBurnActive } = useLiveBurnHelpers(refs);

  const camera = useViewerCamera(refs, {
    boardScene: p.boardScene,
    widthPx,
    heightPx,
    isLiveBurnActive,
  });

  const { resetCamSim } = useCamPlayback(refs, p, {
    scheduleViewUpdate: camera.scheduleViewUpdate,
  });

  useViewerPaint(refs, p, {
    stepMm,
    viewBoxMm,
    syncContentTransform: camera.syncContentTransform,
    isLiveBurnActive,
    readLiveProgress,
    resolveLiveHeadOverride,
  });

  const { onRegisterActions } = p;
  const { applyFitRef } = camera;
  useEffect(() => {
    onRegisterActions?.({
      fitView: () => applyFitRef.current(),
      resetView: () => applyFitRef.current(),
      resetCamSim,
    });
  }, [resetCamSim, onRegisterActions, applyFitRef]);

  return (
    <section className="viewer-shell">
      <div
        ref={refs.stageRef}
        className="viewer-stage viewer-stage--pan"
        {...camera.pointerHandlers}
      >
        <canvas ref={refs.gridCanvasRef} className="viewer-stage-grid" aria-hidden />
        <canvas ref={refs.bedCanvasRef} className="viewer-stage-bed" aria-hidden />
        <div
          ref={refs.contentRef}
          className="viewer-stage-content"
          style={{ width: widthPx, height: heightPx }}
        >
          <canvas ref={refs.boardCanvasRef} className="viewer-stage-board" aria-hidden />
          <canvas
            ref={refs.camCanvasRef}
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
        <canvas ref={refs.headCanvasRef} className="viewer-stage-head" aria-hidden />
      </div>
    </section>
  );
}

export function BoardViewer(props: BoardViewerProps) {
  const [sceneMode] = usePanelPref("viewerSceneMode");
  if (sceneMode === "3d") {
    return <BoardViewer3D {...props} />;
  }
  return <BoardViewer2D {...props} />;
}

import { useMemo, useRef } from "react";

import type { EngraveChain } from "../../lib/cam/serpentine";
import { boardPixelSize } from "../../lib/viewer/displayScale";
import { viewBoxToMm } from "../../lib/gerber/sourceUnits";
import type { EngravePathIndex } from "../../lib/viewer/camEngravePath";
import type { BoardScene } from "../../lib/viewer/boardScene";
import { toMm } from "../../lib/viewer/units";
import type { ResolvedViewerProps } from "./viewerTypes";

/**
 * Shared imperative state for the viewer hooks. Prop mirrors are re-assigned on
 * every render (same as the former inline refs in BoardViewer).
 */
export function useViewerRefs(p: ResolvedViewerProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const gridCanvasRef = useRef<HTMLCanvasElement>(null);
  const bedCanvasRef = useRef<HTMLCanvasElement>(null);
  const boardCanvasRef = useRef<HTMLCanvasElement>(null);
  const camCanvasRef = useRef<HTMLCanvasElement>(null);
  const headCanvasRef = useRef<HTMLCanvasElement>(null);
  const boardSceneRef = useRef<BoardScene | null>(p.boardScene);
  boardSceneRef.current = p.boardScene;

  const fitScaleRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);

  const placementActiveRef = useRef(p.placementActive);
  const placeXRef = useRef(p.placeX);
  const placeYRef = useRef(p.placeY);
  const onPlacementChangeRef = useRef(p.onPlacementChange);
  const onPlacementCommitRef = useRef(p.onPlacementCommit);

  const viewBoxMm = useMemo(() => viewBoxToMm(p.viewBox, p.sourceUnits), [p.viewBox, p.sourceUnits]);
  const { widthPx, heightPx } = boardPixelSize(p.viewBox, p.sourceUnits);
  const stepMm = toMm(p.gridStep, p.unit);

  const viewBoxRef = useRef(p.viewBox);
  const viewBoxMmRef = useRef(viewBoxMm);
  const stepMmRef = useRef(stepMm);
  const gridStyleRef = useRef(p.gridStyle);
  const widthPxRef = useRef(widthPx);
  const heightPxRef = useRef(heightPx);
  const camSpotDiameterSourceRef = useRef(p.camSpotDiameterSource);
  const camToolDiameterSourceRef = useRef(p.camToolDiameterSource);
  const camDrillModeRef = useRef(p.camDrillMode);
  const camChainsRef = useRef<EngraveChain[]>(p.camChains ?? []);
  const camMeshRef = useRef(p.camMesh);
  const camOverlayVisibleRef = useRef(p.camOverlayVisible);
  const camSimActiveRef = useRef(p.camSimActive);
  const liveExecutionActiveRef = useRef(p.liveExecutionActive);
  const liveExecutionProgressSourceRef = useRef(p.liveExecutionProgressRef);
  const liveExecutionStreamingSourceRef = useRef(p.liveExecutionStreamingRef);
  const liveExecutionSentSourceRef = useRef(p.liveExecutionSentRef);
  const camSimPlayingRef = useRef(p.camSimPlaying);
  const camSimProgressRef = useRef(p.camSimProgress);
  const camSimSpeedRef = useRef(p.camSimSpeed);
  const camSimFeedRateRef = useRef(p.camSimFeedRate);
  const camSimLengthMmRef = useRef(p.camSimLengthMm);
  const camSimDurationSecRef = useRef(p.camSimDurationSec);
  const camSimMotionRef = useRef(p.camSimMotion);
  const camJobRef = useRef(p.camJob);
  const sourceUnitsRef = useRef(p.sourceUnits);
  const viewModeRef = useRef(p.viewMode);
  const flipHorizontalRef = useRef(p.flipHorizontal);
  const viewerToolRef = useRef(p.viewerTool);
  const headMarkerRef = useRef(p.headMarkerSource);
  const workAreaRef = useRef(p.workAreaSource);
  const workZeroRef = useRef(p.workZeroSource);
  const camSimShowHeadRef = useRef(p.camSimShowHead);
  /** Sim / burn head in source coords — drawn on the stage head layer (not clipped by board). */
  const pathHeadRef = useRef<[number, number] | null>(null);
  viewBoxRef.current = p.viewBox;
  viewBoxMmRef.current = viewBoxMm;
  stepMmRef.current = stepMm;
  gridStyleRef.current = p.gridStyle;
  widthPxRef.current = widthPx;
  heightPxRef.current = heightPx;
  camSpotDiameterSourceRef.current = p.camSpotDiameterSource;
  camToolDiameterSourceRef.current = p.camToolDiameterSource;
  camDrillModeRef.current = p.camDrillMode;
  camChainsRef.current = p.camChains ?? [];
  camMeshRef.current = p.camMesh;
  camOverlayVisibleRef.current = p.camOverlayVisible;
  camSimActiveRef.current = p.camSimActive;
  liveExecutionActiveRef.current = p.liveExecutionActive;
  liveExecutionProgressSourceRef.current = p.liveExecutionProgressRef;
  liveExecutionStreamingSourceRef.current = p.liveExecutionStreamingRef;
  liveExecutionSentSourceRef.current = p.liveExecutionSentRef;
  camSimPlayingRef.current = p.camSimPlaying;
  camSimSpeedRef.current = p.camSimSpeed;
  camSimFeedRateRef.current = p.camSimFeedRate;
  camSimLengthMmRef.current = p.camSimLengthMm;
  camSimDurationSecRef.current = p.camSimDurationSec;
  camSimMotionRef.current = p.camSimMotion;
  camJobRef.current = p.camJob;
  sourceUnitsRef.current = p.sourceUnits;
  viewModeRef.current = p.viewMode;
  flipHorizontalRef.current = p.flipHorizontal;
  viewerToolRef.current = p.viewerTool;
  placementActiveRef.current = p.placementActive;
  placeXRef.current = p.placeX;
  placeYRef.current = p.placeY;
  onPlacementChangeRef.current = p.onPlacementChange;
  onPlacementCommitRef.current = p.onPlacementCommit;
  headMarkerRef.current = p.headMarkerSource;
  workAreaRef.current = p.workAreaSource;
  workZeroRef.current = p.workZeroSource;
  camSimShowHeadRef.current = p.camSimShowHead;

  const onStatusChangeRef = useRef(p.onStatusChange);
  onStatusChangeRef.current = p.onStatusChange;
  const onCamSimCompleteRef = useRef(p.onCamSimComplete);
  onCamSimCompleteRef.current = p.onCamSimComplete;
  const camSimUiRefProp = useRef(p.camSimUiRef);
  camSimUiRefProp.current = p.camSimUiRef;
  const gcodeSimMapRefProp = useRef(p.gcodeSimMapRef);
  gcodeSimMapRefProp.current = p.gcodeSimMapRef;

  // Shared between live/sim playback and the paint layer.
  const pathIndexRef = useRef<EngravePathIndex | null>(null);
  const holeJobRef = useRef(false);
  const lastLivePaintRef = useRef({ sent: -1, progress: -1 });

  // Paint callbacks, published by useViewerPaint for hooks that run before it.
  const redrawHeadLayerRef = useRef<(() => void) | null>(null);
  const redrawCamLayerRef = useRef<(() => void) | null>(null);
  const applyFullViewRef = useRef<(() => void) | null>(null);
  const applyPanViewRef = useRef<(() => void) | null>(null);

  return {
    widthPx,
    heightPx,
    viewBoxMm,
    stepMm,
    refs: {
      stageRef,
      contentRef,
      gridCanvasRef,
      bedCanvasRef,
      boardCanvasRef,
      camCanvasRef,
      headCanvasRef,
      boardSceneRef,
      fitScaleRef,
      panRef,
      zoomRef,
      placementActiveRef,
      placeXRef,
      placeYRef,
      onPlacementChangeRef,
      onPlacementCommitRef,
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
      liveExecutionActiveRef,
      liveExecutionProgressSourceRef,
      liveExecutionStreamingSourceRef,
      liveExecutionSentSourceRef,
      camSimPlayingRef,
      camSimProgressRef,
      camSimSpeedRef,
      camSimFeedRateRef,
      camSimLengthMmRef,
      camSimDurationSecRef,
      camSimMotionRef,
      camJobRef,
      sourceUnitsRef,
      viewModeRef,
      flipHorizontalRef,
      viewerToolRef,
      headMarkerRef,
      workAreaRef,
      workZeroRef,
      camSimShowHeadRef,
      pathHeadRef,
      onStatusChangeRef,
      onCamSimCompleteRef,
      camSimUiRefProp,
      gcodeSimMapRefProp,
      pathIndexRef,
      holeJobRef,
      lastLivePaintRef,
      redrawHeadLayerRef,
      redrawCamLayerRef,
      applyFullViewRef,
      applyPanViewRef,
    },
  };
}

export type ViewerRefs = ReturnType<typeof useViewerRefs>["refs"];

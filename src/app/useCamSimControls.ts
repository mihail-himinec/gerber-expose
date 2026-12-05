import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";

import type { ViewerActions } from "../components/BoardViewer";
import type { ExposureSimIslandHandle } from "../components/ExposureSimIsland";
import type { GcodeSimMinimapHandle } from "../components/GcodeSimMinimap";
import type { GcodeJob } from "../lib/cam/gcode";
import { buildGcodeSimMap, type GcodeSimMap } from "../lib/cam/gcodeSimMap";
import type { EngraveChain } from "../lib/cam/serpentine";
import type { OperationKind } from "../lib/machine";
import type { WorkspaceMode } from "../lib/ui/panelPrefs";
import type { CamSimUiRefs } from "../lib/viewer/camSimUi";

export type CamSimControlsDeps = {
  activeOp: OperationKind;
  job: GcodeJob | null;
  displayChains: EngraveChain[];
  liveRunActive: boolean;
  liveExecutionSentRef: RefObject<number>;
  setWorkspaceMode: (mode: WorkspaceMode) => void;
  viewerActionsRef: RefObject<ViewerActions | null>;
  gcodeMinimapRef: RefObject<GcodeSimMinimapHandle | null>;
  gcodeSimMapRef: { current: GcodeSimMap | null };
};

export function useCamSimControls({
  activeOp,
  job,
  displayChains,
  liveRunActive,
  liveExecutionSentRef,
  setWorkspaceMode,
  viewerActionsRef,
  gcodeMinimapRef,
  gcodeSimMapRef,
}: CamSimControlsDeps) {
  const [simOpen, setSimOpen] = useState(false);
  const [simPlaying, setSimPlaying] = useState(false);
  const [simProgress, setSimProgress] = useState(0);
  const [simSpeed, setSimSpeed] = useState(10);
  const [showGcodeMinimap, setShowGcodeMinimap] = useState(false);
  const exposureSimRef = useRef<ExposureSimIslandHandle>(null);
  const camSimUiRef = useRef<CamSimUiRefs>({});

  const simMap = useMemo(() => (job ? buildGcodeSimMap(job.gcode) : null), [job]);
  gcodeSimMapRef.current = simMap;

  useEffect(() => {
    camSimUiRef.current.setProgress = (progress) => {
      exposureSimRef.current?.setProgress(progress);
    };
    camSimUiRef.current.setActiveLine = (line) => {
      gcodeMinimapRef.current?.setActiveLine(line);
    };
  });

  const camSimActive = simOpen && displayChains.length > 0;

  useEffect(() => {
    if (!simMap) {
      return;
    }
    if (liveRunActive) {
      const sent = liveExecutionSentRef.current;
      if (sent <= 0) {
        gcodeMinimapRef.current?.reset();
        return;
      }
      const streamIdx = Math.min(sent, simMap.streamLineSourceIndices.length) - 1;
      if (streamIdx >= 0) {
        gcodeMinimapRef.current?.setActiveLine(simMap.streamLineSourceIndices[streamIdx]);
      }
      return;
    }
    if (!camSimActive || !showGcodeMinimap) {
      return;
    }
    requestAnimationFrame(() => {
      const progress = exposureSimRef.current?.getProgress() ?? simProgress;
      gcodeMinimapRef.current?.reset();
      gcodeMinimapRef.current?.setActiveLine(simMap.lineIndexAtProgress(progress).line);
    });
  }, [liveRunActive, camSimActive, showGcodeMinimap, simMap, simProgress]);

  // Close the simulation when the active operation or its job changes.
  useEffect(() => {
    setSimOpen(false);
    setSimPlaying(false);
    setSimProgress(0);
    setShowGcodeMinimap(false);
  }, [activeOp, job]);

  // Open G-code panel and switch to Run when a live job starts.
  const wasLiveRunRef = useRef(false);
  useEffect(() => {
    if (liveRunActive && !wasLiveRunRef.current) {
      setShowGcodeMinimap(true);
      setWorkspaceMode("run");
    }
    wasLiveRunRef.current = liveRunActive;
  }, [liveRunActive, setWorkspaceMode]);

  const syncSimUi = useCallback(
    (progress: number) => {
      setSimProgress(progress);
      exposureSimRef.current?.setProgress(progress);
      gcodeMinimapRef.current?.setActiveLine(simMap?.lineIndexAtProgress(progress).line ?? 0);
    },
    [simMap],
  );

  const handleCamSimComplete = useCallback(() => {
    setSimPlaying(false);
    setSimProgress(1);
    exposureSimRef.current?.setProgress(1);
    gcodeMinimapRef.current?.setActiveLine(simMap?.lineIndexAtProgress(1).line ?? 0);
  }, [simMap]);

  const handleStartSim = useCallback(() => {
    if (displayChains.length === 0) {
      return;
    }
    setWorkspaceMode("path");
    setSimOpen(true);
    setSimProgress(0);
    setSimPlaying(true);
  }, [displayChains.length, setWorkspaceMode]);

  const handleCloseSim = useCallback(() => {
    setSimOpen(false);
    setSimPlaying(false);
    setSimProgress(0);
    setShowGcodeMinimap(false);
  }, []);

  const handleSimPlayPause = useCallback(() => {
    if (simProgress >= 1) {
      syncSimUi(0);
      gcodeMinimapRef.current?.reset();
      viewerActionsRef.current?.resetCamSim();
      setSimPlaying(true);
      return;
    }
    setSimPlaying((prev) => !prev);
  }, [simProgress, syncSimUi]);

  const handleSimReset = useCallback(() => {
    setSimPlaying(false);
    syncSimUi(0);
    gcodeMinimapRef.current?.reset();
    viewerActionsRef.current?.resetCamSim();
  }, [syncSimUi]);

  const handleSimProgressChange = useCallback(
    (progress: number) => {
      setSimPlaying(false);
      syncSimUi(progress);
    },
    [syncSimUi],
  );

  return {
    simOpen,
    simPlaying,
    simProgress,
    simSpeed,
    setSimSpeed,
    showGcodeMinimap,
    setShowGcodeMinimap,
    exposureSimRef,
    camSimUiRef,
    camSimActive,
    handleCamSimComplete,
    handleStartSim,
    handleCloseSim,
    handleSimPlayPause,
    handleSimReset,
    handleSimProgressChange,
  };
}

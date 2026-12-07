import { useCallback, useEffect, useMemo, useRef, type RefObject } from "react";

import { useShallow } from "zustand/react/shallow";
import type { ViewerActions } from "../components/BoardViewer";
import type { ExposureSimIslandHandle } from "../components/ExposureSimIsland";
import { buildGcodeSimMap } from "../lib/cam/gcodeSimMap";
import type { CamSimUiRefs } from "../lib/viewer/camSimUi";
import { EMPTY_CHAINS } from "./appHelpers";
import {
  appStore,
  gcodeMinimapRef,
  gcodeSimMapRef,
  liveExecutionSentRef,
  selectLiveRunActive,
  useAppStore,
} from "./store";

export type CamSimControlsDeps = {
  viewerActionsRef: RefObject<ViewerActions | null>;
};

export function useCamSimControls({ viewerActionsRef }: CamSimControlsDeps) {
  const { activeOp, job, displayChains, simOpen, simPlaying, simProgress, simSpeed, showGcodeMinimap } =
    useAppStore(
      useShallow((s) => {
        const preview = s.previews[s.activeOp];
        return {
          activeOp: s.activeOp,
          job: preview?.job ?? null,
          displayChains: preview?.displayChains ?? EMPTY_CHAINS,
          simOpen: s.simOpen,
          simPlaying: s.simPlaying,
          simProgress: s.simProgress,
          simSpeed: s.simSpeed,
          showGcodeMinimap: s.showGcodeMinimap,
        };
      }),
    );
  const liveRunActive = useAppStore(selectLiveRunActive);
  const {
    setSimPlaying,
    setSimProgress,
    setSimSpeed,
    setShowGcodeMinimap,
    openSim,
    resetSimUi,
    setWorkspaceMode,
  } = appStore.getState();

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
    resetSimUi();
  }, [activeOp, job]);

  // Open G-code panel and switch to Run when a live job starts.
  const wasLiveRunRef = useRef(false);
  useEffect(() => {
    if (liveRunActive && !wasLiveRunRef.current) {
      setShowGcodeMinimap(true);
      setWorkspaceMode("run");
    }
    wasLiveRunRef.current = liveRunActive;
  }, [liveRunActive]);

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
    openSim();
  }, [displayChains.length]);

  const handleSimPlayPause = useCallback(() => {
    const liveProgress = exposureSimRef.current?.getProgress() ?? simProgress;
    if (liveProgress >= 1) {
      syncSimUi(0);
      gcodeMinimapRef.current?.reset();
      viewerActionsRef.current?.resetCamSim();
      setSimPlaying(true);
      return;
    }
    if (simPlaying) {
      // Commit RAF-driven progress before pausing — store often still has 0.
      setSimProgress(liveProgress);
      setSimPlaying(false);
      return;
    }
    setSimPlaying(true);
  }, [simPlaying, simProgress, syncSimUi]);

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
    gcodeMinimapRef,
    gcodeSimMapRef,
    handleCamSimComplete,
    handleStartSim,
    handleCloseSim: resetSimUi,
    handleSimPlayPause,
    handleSimReset,
    handleSimProgressChange,
  };
}

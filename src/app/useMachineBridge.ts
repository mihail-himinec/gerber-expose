import { useCallback, useEffect, useMemo, useRef } from "react";

import { useShallow } from "zustand/react/shallow";
import type { MachineStatusChip } from "../components/AppToolbar";
import { useI18n } from "../i18n";
import { engraveProgressAtLineCount, liveProgressAtLineCount } from "../lib/cam/gcodeSimMap";
import type { GcodeJob } from "../lib/cam/gcode";
import { formatCount } from "../lib/formatCount";
import { formatGrblState, formatGrblStateShort, parseGrblStateName, type GrblStateKey } from "../lib/grbl/grblState";
import {
  deleteGcodeFile,
  getGcodeFile,
  listGcodeFiles,
  saveGcodeFile,
} from "../lib/gcode/storage";
import { exposureLayerLabel, gcodeFilenameForLayer } from "../lib/gerber/exposureLayer";
import type { MachineStreamProgress, OperationKind } from "../lib/machine";
import { OPERATION_KINDS } from "../lib/machine/profile";
import type { ProjectSource } from "../lib/project/types";
import { confirmDialog } from "../lib/ui/confirmDialog";
import {
  appStore,
  gcodeMinimapRef,
  gcodeSimMapRef,
  liveExecutionProgressRef,
  liveExecutionSentRef,
  liveExecutionStreamingRef,
  liveExecutionTickRef,
  machineConsoleRef,
  selectMachineBusy,
  useAppStore,
} from "./store";

export type MachineBridgeDeps = {
  projectDisplayName: (source: ProjectSource) => string;
};

export function useMachineBridge({ projectDisplayName }: MachineBridgeDeps) {
  const { t, locale } = useI18n();
  const {
    project,
    projectSource,
    activeOp,
    previews,
    profilesData,
    machineStatuses,
    terminalBinding,
    jobBinding,
    sdBinding,
    pendingSdUpload,
    sdUploadStatus,
    sdUploadProgress,
    gcodeFiles,
    selectedGcodeId,
    liveStreamUi,
  } = useAppStore(
    useShallow((s) => ({
      project: s.project,
      projectSource: s.projectSource,
      activeOp: s.activeOp,
      previews: s.previews,
      profilesData: s.profilesData,
      machineStatuses: s.machineStatuses,
      terminalBinding: s.terminalBinding,
      jobBinding: s.jobBinding,
      sdBinding: s.sdBinding,
      pendingSdUpload: s.pendingSdUpload,
      sdUploadStatus: s.sdUploadStatus,
      sdUploadProgress: s.sdUploadProgress,
      gcodeFiles: s.gcodeFiles,
      selectedGcodeId: s.selectedGcodeId,
      liveStreamUi: s.liveStreamUi,
    })),
  );
  const machineBusy = useAppStore(selectMachineBusy);
  const {
    persistProfiles,
    assignProfile,
    updateMachineStatus,
    setMachineStreamProgress,
    setTerminalBinding,
    setJobBinding,
    setSdBinding,
    setPendingSdUpload,
    setSdUploadStatus,
    setSdUploadProgress,
    setGcodeFiles,
    setSelectedGcodeId,
    setLiveStreamUi,
    setWorkspaceMode,
    setTerminalCollapsed,
    setError,
    setFlashMessage,
  } = appStore.getState();

  const pendingRunRef = useRef<GcodeJob | null>(null);
  const footerProgressAtRef = useRef(0);
  const footerProgressSentRef = useRef(-1);

  const machineStatus = machineStatuses[activeOp];

  const applyLiveExecutionProgress = useCallback(
    (progress: MachineStreamProgress | null, streaming: boolean) => {
      liveExecutionStreamingRef.current = streaming;
      setLiveStreamUi(streaming);
      if (streaming && progress && progress.total > 0) {
        liveExecutionSentRef.current = progress.sent;
        const map = gcodeSimMapRef.current;
        const state = appStore.getState();
        const drillMode = state.previews[state.activeOp]?.drillMode ?? false;
        // Laser hatch: progress by completed G1 length so the burn trail keeps up
        // with the toolhead. Drill/mill: raw stream line ratio (includes G0 travels).
        liveExecutionProgressRef.current = map
          ? drillMode
            ? liveProgressAtLineCount(map, progress.sent, progress.total)
            : engraveProgressAtLineCount(map, progress.sent)
          : Math.min(1, progress.sent / progress.total);
        // Same G-code view as the simulator: highlight the last acknowledged line
        // in the minimap (data already in memory — no per-line IPC console dump).
        if (map && progress.sent > 0) {
          const streamIdx = Math.min(progress.sent, map.streamLineSourceIndices.length) - 1;
          if (streamIdx >= 0) {
            gcodeMinimapRef.current?.setActiveLine(map.streamLineSourceIndices[streamIdx]);
          }
        }
      } else if (!streaming) {
        liveExecutionSentRef.current = 0;
        liveExecutionProgressRef.current = 0;
      }
      // Coalesce paints — GRBL progress can arrive faster than the display needs.
      liveExecutionTickRef.current?.();
    },
    [],
  );

  const handleStreamUiFrame = useCallback(
    (op: OperationKind, progress: MachineStreamProgress | null, streaming: boolean) => {
      if (op !== activeOp) {
        return;
      }
      applyLiveExecutionProgress(progress, streaming);

      // Footer progress — same ticks as the live burn trail (not the MachinePanel
      // status pipeline, which could stay at 0% while refs kept advancing).
      if (streaming && progress && progress.total > 0) {
        const now = performance.now();
        const sentChanged = progress.sent !== footerProgressSentRef.current;
        const due = now - footerProgressAtRef.current >= 200;
        const finished = progress.sent >= progress.total;
        if (sentChanged && (due || finished || footerProgressSentRef.current < 0)) {
          footerProgressAtRef.current = now;
          footerProgressSentRef.current = progress.sent;
          setMachineStreamProgress(op, progress.sent, progress.total);
        }
      } else if (!streaming) {
        footerProgressSentRef.current = -1;
        footerProgressAtRef.current = 0;
      }
    },
    [activeOp, applyLiveExecutionProgress],
  );

  const tryStartPendingRun = useCallback(() => {
    const pending = pendingRunRef.current;
    const binding = appStore.getState().jobBinding;
    if (!pending || !binding || binding.runDisabled) {
      return;
    }
    pendingRunRef.current = null;
    void binding.runJob(pending);
  }, []);

  useEffect(() => {
    tryStartPendingRun();
  }, [jobBinding, tryStartPendingRun]);

  useEffect(() => {
    if (machineStatus.streaming) {
      setTerminalCollapsed(false);
    }
  }, [machineStatus.streaming]);

  const sharedProfileWarning = useMemo(() => {
    const ids = OPERATION_KINDS.map((op) => profilesData.assignments[op]);
    return new Set(ids).size < ids.length ? t("machine.sharedProfileWarning") : null;
  }, [profilesData.assignments, t]);

  const refreshGcodeFiles = useCallback(async () => {
    try {
      setGcodeFiles(await listGcodeFiles());
    } catch {
      // Ignore unreadable G-code store.
    }
  }, []);

  useEffect(() => {
    void refreshGcodeFiles();
  }, [refreshGcodeFiles]);

  const selectMachineGcode = useCallback(async (id: string | null) => {
    if (!id) {
      setSelectedGcodeId(null);
      return;
    }
    try {
      const file = await getGcodeFile(id);
      if (!file) {
        setSelectedGcodeId(null);
        await refreshGcodeFiles();
        return;
      }
      setSelectedGcodeId(file.id);
    } catch {
      setError(t("errors.downloadGcode"));
    }
  }, [refreshGcodeFiles, t]);

  const handleSendToMachine = useCallback(
    async (options?: { andRun?: boolean }) => {
      const preview = previews[activeOp];
      if (!project || !preview?.job || preview.previewStale || preview.generating) {
        return;
      }
      const layer = preview.layerId
        ? project.readResult.layers.find((item) => item.id === preview.layerId)
        : null;
      const name = layer ? gcodeFilenameForLayer(layer) : `${activeOp}.nc`;
      try {
        const saved = await saveGcodeFile({
          name,
          operation: activeOp,
          layerId: preview.layerId,
          layerLabel: layer ? exposureLayerLabel(layer, t) : null,
          projectName: projectSource ? projectDisplayName(projectSource) : null,
          job: preview.job,
          geometryFingerprint: preview.geometryFingerprint,
        });
        await refreshGcodeFiles();
        setSelectedGcodeId(saved.id);
        setWorkspaceMode("run");
        setFlashMessage(null);
        setError(null);
        if (options?.andRun) {
          pendingRunRef.current = preview.job;
          tryStartPendingRun();
        }
      } catch {
        setError(t("errors.downloadGcode"));
      }
    },
    [
      previews,
      activeOp,
      project,
      projectSource,
      projectDisplayName,
      refreshGcodeFiles,
      t,
      tryStartPendingRun,
    ],
  );

  const getActiveJobInfo = useCallback(() => {
    const preview = previews[activeOp];
    if (!project || !preview?.job || preview.previewStale || preview.generating) return null;
    const layer = preview.layerId
      ? project.readResult.layers.find((item) => item.id === preview.layerId)
      : null;
    const name = layer ? gcodeFilenameForLayer(layer) : `${activeOp}.nc`;
    return { job: preview.job, name, layer };
  }, [previews, activeOp, project]);

  const handleSendAndRun = useCallback(async () => {
    await handleSendToMachine({ andRun: true });
  }, [handleSendToMachine]);

  const handleSendToSd = useCallback(
    (andRun: boolean) => {
      const info = getActiveJobInfo();
      if (!info) return;
      setPendingSdUpload({ name: info.name, gcode: info.job.gcode, andRun });
      setWorkspaceMode("run");
    },
    [getActiveJobInfo],
  );

  const handleDeleteGcodeFile = useCallback(
    async (id: string) => {
      const name = gcodeFiles.find((file) => file.id === id)?.name ?? id;
      if (!(await confirmDialog(t("machine.filesDeleteConfirm", { name })))) return;
      try {
        await deleteGcodeFile(id);
        if (selectedGcodeId === id) {
          setSelectedGcodeId(null);
        }
        await refreshGcodeFiles();
      } catch {
        setError(t("errors.downloadGcode"));
      }
    },
    [gcodeFiles, selectedGcodeId, refreshGcodeFiles, t],
  );

  const selectedGcodeMeta = useMemo(
    () => gcodeFiles.find((file) => file.id === selectedGcodeId) ?? null,
    [gcodeFiles, selectedGcodeId],
  );

  const machineFooterLine = useMemo(() => {
    if (!machineStatus.connected || !machineStatus.port) {
      return null;
    }

    const parts = [
      t("machine.footerConnection", {
        port: machineStatus.port,
        baud: formatCount(machineStatus.baud, locale),
      }),
    ];

    if (machineStatus.grblState) {
      parts.push(
        formatGrblState(machineStatus.grblState, (key: GrblStateKey) => t(`machine.states.${key}`)),
      );
    }

    if (machineStatus.streaming && machineStatus.progressTotal > 0) {
      const percent = Math.min(
        100,
        Math.round((machineStatus.progressSent / machineStatus.progressTotal) * 100),
      );
      parts.push(
        t("machine.progress", {
          sent: formatCount(machineStatus.progressSent, locale),
          total: formatCount(machineStatus.progressTotal, locale),
          percent,
        }),
      );
    }

    return parts.join(" · ");
  }, [machineStatus, locale, t]);

  const machineChip = useMemo((): MachineStatusChip | null => {
    if (!project) {
      return null;
    }

    const stateKey = machineStatus.grblState
      ? parseGrblStateName(machineStatus.grblState).key
      : null;
    let tone: MachineStatusChip["tone"] = "offline";
    if (machineStatus.connected) {
      if (stateKey === "alarm" || stateKey === "door") {
        tone = "alarm";
      } else if (machineStatus.streaming || stateKey === "run" || stateKey === "hold" || stateKey === "jog") {
        tone = "run";
      } else {
        tone = "idle";
      }
    }

    const primary = machineStatus.connected
      ? machineStatus.port || t("machine.summaryConnected")
      : t("machine.offline");

    let secondary: string | null = null;
    if (machineStatus.connected && machineStatus.streaming && machineStatus.paused) {
      secondary = t("machine.states.hold");
    } else if (machineStatus.connected && machineStatus.streaming) {
      secondary = t("machine.streaming");
    } else if (machineStatus.connected && machineStatus.grblState) {
      secondary = formatGrblStateShort(machineStatus.grblState, (key: GrblStateKey) => t(`machine.states.${key}`));
    }

    let detail: string | null = null;
    if (machineStatus.streaming && machineStatus.progressTotal > 0) {
      const percent = Math.min(
        100,
        Math.round((machineStatus.progressSent / machineStatus.progressTotal) * 100),
      );
      detail = selectedGcodeMeta ? `${selectedGcodeMeta.name} ${percent}%` : `${percent}%`;
    } else if (machineStatus.streaming && selectedGcodeMeta) {
      detail = selectedGcodeMeta.name;
    }

    return { tone, connected: machineStatus.connected, primary, secondary, detail };
  }, [project, machineStatus, selectedGcodeMeta, t]);

  return {
    profilesData,
    persistProfiles,
    assignProfile,
    machineStatuses,
    machineStatus,
    machineBusy,
    machineConsoleRef,
    terminalBinding,
    jobBinding,
    sdBinding,
    pendingSdUpload,
    setPendingSdUpload,
    sdUploadStatus,
    setSdUploadStatus,
    sdUploadProgress,
    setSdUploadProgress,
    gcodeFiles,
    selectedGcodeId,
    setSelectedGcodeId,
    liveStreamUi,
    liveExecutionProgressRef,
    liveExecutionStreamingRef,
    liveExecutionSentRef,
    liveExecutionTickRef,
    handleStreamUiFrame,
    handleMachineStatus: updateMachineStatus,
    handleTerminalBinding: setTerminalBinding,
    handleJobBinding: setJobBinding,
    handleSdBinding: setSdBinding,
    sharedProfileWarning,
    refreshGcodeFiles,
    selectMachineGcode,
    handleSendToMachine,
    handleSendAndRun,
    handleSendToSd,
    handleDeleteGcodeFile,
    machineFooterLine,
    machineChip,
  };
}

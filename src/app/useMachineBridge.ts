import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";

import type { MachineStatusChip } from "../components/AppToolbar";
import type { GcodeSimMinimapHandle } from "../components/GcodeSimMinimap";
import type { MachineConsoleHandle } from "../components/MachineConsole";
import type { MachineJobBinding, MachineSdBinding } from "../components/MachineFilesPanel";
import type { MachineTerminalBinding } from "../components/MachineTerminalDock";
import type { OperationPreviewSnapshot } from "../components/OperationWorkspace";
import { useI18n } from "../i18n";
import { engraveProgressAtLineCount, liveProgressAtLineCount, type GcodeSimMap } from "../lib/cam/gcodeSimMap";
import type { GcodeJob } from "../lib/cam/gcode";
import { formatCount } from "../lib/formatCount";
import { formatGrblState, formatGrblStateShort, parseGrblStateName, type GrblStateKey } from "../lib/grbl/grblState";
import type { MachineStatusSnapshot } from "../lib/grbl/machineStatus";
import {
  deleteGcodeFile,
  getGcodeFile,
  listGcodeFiles,
  saveGcodeFile,
  type StoredGcodeFileMeta,
} from "../lib/gcode/storage";
import { exposureLayerLabel, gcodeFilenameForLayer } from "../lib/gerber/exposureLayer";
import type { GerberProject } from "../lib/gerber/types";
import type { MachineProfilesData, MachineStreamProgress, OperationKind } from "../lib/machine";
import { OPERATION_KINDS } from "../lib/machine/profile";
import {
  getAssignedProfile,
  loadMachineProfiles,
  saveMachineProfiles,
  setAssignment,
} from "../lib/machine/profileStore";
import type { ProjectSource } from "../lib/project/types";
import { confirmDialog } from "../lib/ui/confirmDialog";
import type { WorkspaceMode } from "../lib/ui/panelPrefs";
import { machineStatusForProfile } from "./appHelpers";

export type MachineBridgeDeps = {
  project: GerberProject | null;
  projectSource: ProjectSource | null;
  projectDisplayName: (source: ProjectSource) => string;
  activeOp: OperationKind;
  previews: Record<OperationKind, OperationPreviewSnapshot | null>;
  camDrillMode: boolean;
  setWorkspaceMode: (mode: WorkspaceMode) => void;
  setTerminalCollapsed: (collapsed: boolean) => void;
  setError: (message: string | null) => void;
  setFlashMessage: (message: string | null) => void;
  gcodeMinimapRef: RefObject<GcodeSimMinimapHandle | null>;
  gcodeSimMapRef: { current: GcodeSimMap | null };
};

export function useMachineBridge({
  project,
  projectSource,
  projectDisplayName,
  activeOp,
  previews,
  camDrillMode,
  setWorkspaceMode,
  setTerminalCollapsed,
  setError,
  setFlashMessage,
  gcodeMinimapRef,
  gcodeSimMapRef,
}: MachineBridgeDeps) {
  const { t, locale } = useI18n();

  const [profilesData, setProfilesData] = useState<MachineProfilesData>(() =>
    loadMachineProfiles(),
  );
  const [machineStatuses, setMachineStatuses] = useState<
    Record<OperationKind, MachineStatusSnapshot>
  >(() => {
    const data = loadMachineProfiles();
    return {
      exposure: machineStatusForProfile(getAssignedProfile(data, "exposure")),
      mill: machineStatusForProfile(getAssignedProfile(data, "mill")),
    };
  });

  const machineConsoleRef = useRef<MachineConsoleHandle>(null);
  const [terminalBinding, setTerminalBinding] = useState<MachineTerminalBinding | null>(null);
  const [jobBinding, setJobBinding] = useState<MachineJobBinding | null>(null);
  const jobBindingRef = useRef<MachineJobBinding | null>(null);
  jobBindingRef.current = jobBinding;
  const pendingRunRef = useRef<GcodeJob | null>(null);
  const [pendingSdUpload, setPendingSdUpload] = useState<{ name: string; gcode: string; andRun: boolean } | null>(null);
  const [sdUploadStatus, setSdUploadStatus] = useState<string | null>(null);
  const [sdUploadProgress, setSdUploadProgress] = useState<number | null>(null);
  const [sdBinding, setSdBinding] = useState<MachineSdBinding | null>(null);
  const [gcodeFiles, setGcodeFiles] = useState<StoredGcodeFileMeta[]>([]);
  const [selectedGcodeId, setSelectedGcodeId] = useState<string | null>(null);

  const footerProgressAtRef = useRef(0);
  const footerProgressSentRef = useRef(-1);
  const liveExecutionProgressRef = useRef(0);
  const liveExecutionStreamingRef = useRef(false);
  const liveExecutionSentRef = useRef(0);
  const liveExecutionTickRef = useRef<(() => void) | null>(null);
  const [liveStreamUi, setLiveStreamUi] = useState(false);

  const machineStatus = machineStatuses[activeOp];

  const machineBusy = useMemo(
    () => OPERATION_KINDS.some((op) => machineStatuses[op].streaming),
    [machineStatuses],
  );

  const persistProfiles = useCallback((next: MachineProfilesData) => {
    setProfilesData(next);
    saveMachineProfiles(next);
  }, []);

  const assignProfile = useCallback(
    (op: OperationKind, id: string) => {
      persistProfiles(setAssignment(profilesData, op, id));
    },
    [persistProfiles, profilesData],
  );

  const camDrillModeRef = useRef(camDrillMode);
  camDrillModeRef.current = camDrillMode;

  const applyLiveExecutionProgress = useCallback(
    (progress: MachineStreamProgress | null, streaming: boolean) => {
      liveExecutionStreamingRef.current = streaming;
      setLiveStreamUi((prev) => (prev === streaming ? prev : streaming));
      if (streaming && progress && progress.total > 0) {
        liveExecutionSentRef.current = progress.sent;
        const map = gcodeSimMapRef.current;
        // Laser hatch: progress by completed G1 length so the burn trail keeps up
        // with the toolhead. Drill/mill: raw stream line ratio (includes G0 travels).
        liveExecutionProgressRef.current = map
          ? camDrillModeRef.current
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
          const sent = progress.sent;
          const total = progress.total;
          setMachineStatuses((prev) => {
            const cur = prev[op];
            if (
              cur.streaming === true &&
              cur.progressSent === sent &&
              cur.progressTotal === total
            ) {
              return prev;
            }
            return {
              ...prev,
              [op]: {
                ...cur,
                streaming: true,
                progressSent: sent,
                progressTotal: total,
              },
            };
          });
        }
      } else if (!streaming) {
        footerProgressSentRef.current = -1;
        footerProgressAtRef.current = 0;
      }
    },
    [activeOp, applyLiveExecutionProgress],
  );

  const handleMachineStatus = useCallback(
    (op: OperationKind, snapshot: MachineStatusSnapshot) => {
      setMachineStatuses((prev) => {
        const cur = prev[op];
        const sameWpos =
          cur?.wpos === snapshot.wpos ||
          (cur?.wpos != null &&
            snapshot.wpos != null &&
            cur.wpos[0] === snapshot.wpos[0] &&
            cur.wpos[1] === snapshot.wpos[1] &&
            cur.wpos[2] === snapshot.wpos[2]);
        if (
          cur &&
          cur.connected === snapshot.connected &&
          cur.port === snapshot.port &&
          cur.streaming === snapshot.streaming &&
          cur.paused === snapshot.paused &&
          cur.progressSent === snapshot.progressSent &&
          cur.progressTotal === snapshot.progressTotal &&
          cur.grblState === snapshot.grblState &&
          sameWpos
        ) {
          return prev;
        }
        return { ...prev, [op]: snapshot };
      });
    },
    [],
  );

  const handleTerminalBinding = useCallback((binding: MachineTerminalBinding | null) => {
    setTerminalBinding(binding);
  }, []);

  const handleJobBinding = useCallback((binding: MachineJobBinding | null) => {
    setJobBinding(binding);
  }, []);

  const handleSdBinding = useCallback((binding: MachineSdBinding | null) => {
    setSdBinding(binding);
  }, []);

  const tryStartPendingRun = useCallback(() => {
    const pending = pendingRunRef.current;
    const binding = jobBindingRef.current;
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
      setWorkspaceMode,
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
    [getActiveJobInfo, setWorkspaceMode],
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
    handleMachineStatus,
    handleTerminalBinding,
    handleJobBinding,
    handleSdBinding,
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

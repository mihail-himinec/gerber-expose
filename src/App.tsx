import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { isTauri } from "@tauri-apps/api/core";
import "./App.css";
import { AppSettingsModal } from "./components/AppSettingsModal";
import { AppStatusBar } from "./components/AppStatusBar";
import { AppToolbar, type MachineStatusChip } from "./components/AppToolbar";
import { BoardViewer, type ViewerActions } from "./components/BoardViewer";
import { ExposureSimIsland, type ExposureSimIslandHandle } from "./components/ExposureSimIsland";
import { LiveRunIsland } from "./components/LiveRunIsland";
import { GcodeSimMinimap, type GcodeSimMinimapHandle } from "./components/GcodeSimMinimap";
import { LayerPanel } from "./components/LayerPanel";
import { LoadingSplash, type LoadingPhase } from "./components/LoadingSplash";
import type { MachineConsoleHandle } from "./components/MachineConsole";
import {
  MachineTerminalDock,
  type MachineTerminalBinding,
} from "./components/MachineTerminalDock";
import { MachineBar } from "./components/MachineBar";
import { MachinePanel } from "./components/MachinePanel";
import { MachineFilesPanel, type MachineJobBinding, type MachineSdBinding } from "./components/MachineFilesPanel";
import { OperationModePicker } from "./components/OperationModePicker";
import {
  OperationWorkspace,
  type OperationInitialState,
  type OperationPreviewSnapshot,
  type PlacementHandlers,
} from "./components/OperationWorkspace";
import { ResizablePanel } from "./components/ResizablePanel";
import { StartScreen } from "./components/StartScreen";
import { ViewSideIsland } from "./components/ViewSideIsland";
import { ViewerToolsIsland, type ViewerTool } from "./components/ViewerToolsIsland";
import type { BoardViewMode } from "./lib/viewer/viewMode";
import { usePanelPref } from "./lib/ui/panelPrefs";
import { DEFAULT_EXPOSURE_SETTINGS } from "./lib/cam/defaultSettings";
import type { EngraveChain } from "./lib/cam/serpentine";
import { formatCount } from "./lib/formatCount";
import { formatGrblState, formatGrblStateShort, parseGrblStateName, type GrblStateKey } from "./lib/grbl/grblState";
import {
  DEFAULT_MACHINE_STATUS,
  type MachineStatusSnapshot,
} from "./lib/grbl/machineStatus";
import type { MachineProfile, MachineProfilesData, MachineStreamProgress, OperationKind } from "./lib/machine";
import { OPERATION_KINDS } from "./lib/machine/profile";
import {
  getAssignedProfile,
  loadMachineProfiles,
  saveMachineProfiles,
  setAssignment,
} from "./lib/machine/profileStore";
import { buildBoardScene } from "./lib/viewer/boardScene";
import { jobMmToDisplay } from "./lib/viewer/jobDisplayMap";
import {
  exposureLayerLabel,
  gcodeFilenameForLayer,
  inferInitialViewMode,
  isGcodeLayer,
  viewModeForLayerSide,
} from "./lib/gerber/exposureLayer";
import {
  deleteGcodeFile,
  getGcodeFile,
  listGcodeFiles,
  saveGcodeFile,
  type StoredGcodeFileMeta,
} from "./lib/gcode/storage";
import { loadGerberFiles } from "./lib/gerber/loadGerber";
import { fetchSampleFiles, listSampleProjects } from "./lib/gerber/loadSamples";
import type { GerberProject } from "./lib/gerber/types";
import { clearAutosave, loadAutosave, saveAutosave } from "./lib/project/autosave";
import { confirmDialog } from "./lib/ui/confirmDialog";
import { syncNativeAppMenu } from "./lib/app/nativeMenu";
import {
  getRecentSnapshot,
  inlineProjectName,
  listRecentProjects,
  projectSourceKey,
  removeRecentProject,
  upsertRecentProject,
  type RecentProjectMeta,
} from "./lib/project/recentProjects";
import { renderProjectThumbnail } from "./lib/viewer/thumbnail";
import { readProjectFileFromDisk, saveProjectFile } from "./lib/project/projectFile";
import { restoredSessionFromProject, augmentRestoredSessionWithCamPreview } from "./lib/project/restore";
import {
  buildProjectSnapshot,
  filesFromProjectSource,
  parseProjectFile,
  readFilesAsSource,
} from "./lib/project/serialize";
import type {
  LaserProjectV1,
  OperationSessionState,
  ProjectSource,
  RestoredSessionUi,
} from "./lib/project/types";
import {
  defaultGridStep,
  fromMm,
  GRID_STEP_OPTIONS,
  toMm,
  type DisplayUnit,
} from "./lib/viewer/units";
import { DEFAULT_GRID_STYLE, type GridStyle } from "./lib/viewer/gridStyle";
import { translateError, useI18n } from "./i18n";
import {
  buildGcodeSimMap,
  engraveProgressAtLineCount,
  liveProgressAtLineCount,
  type GcodeSimMap,
} from "./lib/cam/gcodeSimMap";
import type { GcodeJob } from "./lib/cam/gcode";
import type { CamSimUiRefs } from "./lib/viewer/camSimUi";

const EMPTY_CHAINS: EngraveChain[] = [];

function machineStatusForProfile(profile: MachineProfile | undefined): MachineStatusSnapshot {
  if (!profile) {
    return DEFAULT_MACHINE_STATUS;
  }
  return {
    ...DEFAULT_MACHINE_STATUS,
    tool: profile.tool,
    workAreaMm:
      profile.workWidthMm > 0 && profile.workHeightMm > 0
        ? { width: profile.workWidthMm, height: profile.workHeightMm }
        : null,
  };
}

/** Measure/select tools are not implemented yet — keep the canvas on pan. */
function coerceViewerTool(tool: ViewerTool | undefined): ViewerTool {
  return tool === "pan" ? "pan" : "pan";
}

function App() {
  const { t, locale } = useI18n();
  const sampleProjects = useMemo(() => listSampleProjects(), []);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const projectInputRef = useRef<HTMLInputElement>(null);
  const viewerActionsRef = useRef<ViewerActions | null>(null);
  const placementHandlersRef = useRef<PlacementHandlers | null>(null);
  const skipPersistRef = useRef(true);
  const [project, setProject] = useState<GerberProject | null>(null);
  const [projectSource, setProjectSource] = useState<ProjectSource | null>(null);
  const [recentProjects, setRecentProjects] = useState<RecentProjectMeta[]>([]);
  const recentThumbRef = useRef<{ id: string; data: string } | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);
  const [loading, setLoading] = useState(false);
  const [loadingPhase, setLoadingPhase] = useState<LoadingPhase>("preparing");
  const [loadingFileCount, setLoadingFileCount] = useState<number | undefined>();
  const [loadingSample, setLoadingSample] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [visibleLayerIds, setVisibleLayerIds] = useState<Set<string>>(new Set());
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [layerOpacities, setLayerOpacities] = useState<Record<string, number>>({});
  const [layerColors, setLayerColors] = useState<Record<string, string>>({});

  const [profilesData, setProfilesData] = useState<MachineProfilesData>(() =>
    loadMachineProfiles(),
  );
  const [activeOp, setActiveOp] = useState<OperationKind>("exposure");

  const [previews, setPreviews] = useState<Record<OperationKind, OperationPreviewSnapshot | null>>(
    { exposure: null, mill: null },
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
  const [initialOps, setInitialOps] = useState<Record<OperationKind, OperationInitialState | undefined>>(
    { exposure: undefined, mill: undefined },
  );
  const [workspaceEpoch, setWorkspaceEpoch] = useState(0);

  const [simOpen, setSimOpen] = useState(false);
  const [simPlaying, setSimPlaying] = useState(false);
  const [simProgress, setSimProgress] = useState(0);
  const [simSpeed, setSimSpeed] = useState(10);
  const [showGcodeMinimap, setShowGcodeMinimap] = useState(false);
  const [flashMessage, setFlashMessage] = useState<string | null>(null);
  const machineConsoleRef = useRef<MachineConsoleHandle>(null);
  const [leftPanelCollapsed, setLeftPanelCollapsed] = usePanelPref("leftPanelCollapsed");
  const [rightPanelCollapsed, setRightPanelCollapsed] = usePanelPref("rightPanelCollapsed");
  const [terminalCollapsed, setTerminalCollapsed] = usePanelPref("terminalCollapsed");
  const [workspaceMode, setWorkspaceMode] = usePanelPref("workspaceMode");
  const [terminalHeight, setTerminalHeight] = useState(200);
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
  const [appSettingsOpen, setAppSettingsOpen] = useState(false);

  const [viewMode, setViewMode] = useState<BoardViewMode>("top");
  const [displayUnit, setDisplayUnit] = useState<DisplayUnit>("mm");
  const [gridStep, setGridStep] = useState(defaultGridStep("mm"));
  const [gridStyle, setGridStyle] = useState<GridStyle>(DEFAULT_GRID_STYLE);
  const [viewerCursor, setViewerCursor] = useState<{ x: number; y: number } | null>(null);
  const [viewerZoom, setViewerZoom] = useState(100);
  const [viewerTool, setViewerTool] = useState<ViewerTool>("pan");
  const [flipHorizontal, setFlipHorizontal] = useState(false);
  const gcodeMinimapRef = useRef<GcodeSimMinimapHandle>(null);
  const exposureSimRef = useRef<ExposureSimIslandHandle>(null);
  const camSimUiRef = useRef<CamSimUiRefs>({});
  const gcodeSimMapRef = useRef<GcodeSimMap | null>(null);
  const footerProgressAtRef = useRef(0);
  const footerProgressSentRef = useRef(-1);
  const liveExecutionProgressRef = useRef(0);
  const liveExecutionStreamingRef = useRef(false);
  const liveExecutionSentRef = useRef(0);
  const liveExecutionTickRef = useRef<(() => void) | null>(null);
  const [liveStreamUi, setLiveStreamUi] = useState(false);

  // ── Derived: active operation drives the shared viewer / simulation ─────────
  const activePreview = previews[activeOp];
  const displayChains = activePreview?.displayChains ?? EMPTY_CHAINS;
  const job = activePreview?.job ?? null;
  const showHatch = activePreview?.showHatch ?? false;
  const camDrillMode = activePreview?.drillMode ?? false;
  const millLayerType = useMemo(() => {
    if (activeOp !== "mill" || !project || !activePreview?.layerId) {
      return null;
    }
    return project.readResult.layers.find((l) => l.id === activePreview.layerId)?.type ?? null;
  }, [activeOp, project, activePreview?.layerId]);
  const previewStale = activePreview?.previewStale ?? false;
  const generatingExposure = activePreview?.generating ?? false;
  const engraveLengthMm = activePreview?.engraveLengthMm ?? 0;
  const simDurationSec = activePreview?.simDurationSec ?? 0;
  const simMotion = activePreview?.simMotion ?? null;
  const feedRate = activePreview?.feedRate ?? DEFAULT_EXPOSURE_SETTINGS.feedRate;
  const camSpotDiameterSource = activePreview?.spotDiameterSource;
  const camToolDiameterSource = activePreview?.toolDiameterSource;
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

  const handlePreview = useCallback((snapshot: OperationPreviewSnapshot) => {
    setPreviews((prev) => ({ ...prev, [snapshot.op]: snapshot }));
  }, []);

  const handleRegisterPlacement = useCallback((handlers: PlacementHandlers | null) => {
    placementHandlersRef.current = handlers;
  }, []);

  const handlePlacementChange = useCallback((nextX: number, nextY: number) => {
    placementHandlersRef.current?.setPlace(nextX, nextY);
  }, []);

  const handlePlacementCommit = useCallback(() => {
    placementHandlersRef.current?.commit();
  }, []);

  const sharedProfileWarning = useMemo(() => {
    const ids = OPERATION_KINDS.map((op) => profilesData.assignments[op]);
    return new Set(ids).size < ids.length ? t("machine.sharedProfileWarning") : null;
  }, [profilesData.assignments, t]);

  const handleViewerStatus = useCallback(
    (status: { cursor: { x: number; y: number } | null; zoom: number }) => {
      setViewerCursor(status.cursor);
      setViewerZoom(status.zoom);
    },
    [],
  );

  const refreshRecents = useCallback(async () => {
    try {
      setRecentProjects(await listRecentProjects());
    } catch {
      // Ignore an unreadable recents store.
    }
  }, []);

  const projectDisplayName = useCallback(
    (source: ProjectSource): string => {
      if (source.kind === "sample") {
        return sampleProjects.find((sample) => sample.id === source.id)?.title ?? source.id;
      }
      return inlineProjectName(source.files.map((file) => file.name));
    },
    [sampleProjects],
  );

  const resetSharedSession = useCallback(() => {
    setPreviews({ exposure: null, mill: null });
    setSimOpen(false);
    setSimPlaying(false);
    setSimProgress(0);
    setShowGcodeMinimap(false);
    setFlashMessage(null);
  }, []);

  const applyRestoredSession = useCallback(
    (loaded: GerberProject, session: RestoredSessionUi, source: ProjectSource) => {
      setProject(loaded);
      setProjectSource(source);
      setVisibleLayerIds(session.visibleLayerIds);
      setSelectedLayerId(session.selectedLayerId);
      setLayerOpacities(session.layerOpacities);
      setLayerColors(session.layerColors);
      setViewMode(session.viewMode);
      setDisplayUnit(session.displayUnit);
      setGridStep(session.gridStep);
      setGridStyle(session.gridStyle);
      setFlipHorizontal(session.flipHorizontal);
      setViewerTool(coerceViewerTool(session.viewerTool));
      setActiveOp(session.activeOperation);
      setInitialOps({
        exposure: session.operations.exposure,
        mill: session.operations.mill,
      });
      setWorkspaceEpoch((n) => n + 1);
      resetSharedSession();
    },
    [resetSharedSession],
  );

  const applyLoadedProject = useCallback(
    (loaded: GerberProject) => {
      setProject(loaded);
      setVisibleLayerIds(new Set(loaded.readResult.layers.map((layer) => layer.id)));
      setSelectedLayerId(loaded.readResult.layers[0]?.id ?? null);
      setLayerOpacities({});
      setLayerColors({});

      const initialView = inferInitialViewMode(
        loaded.readResult.layers,
        loaded.readResult.layers[0]?.id,
      );
      setViewMode(initialView);
      setActiveOp("exposure");
      setInitialOps({ exposure: undefined, mill: undefined });
      setWorkspaceEpoch((n) => n + 1);
      resetSharedSession();
    },
    [resetSharedSession],
  );

  const beginLoading = useCallback(async (options: { sample: boolean; fileCount?: number }) => {
    setLoading(true);
    setLoadingSample(options.sample);
    setLoadingFileCount(options.fileCount);
    setLoadingPhase("preparing");
    setError(null);
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
  }, []);

  const endLoading = useCallback(() => {
    setLoading(false);
    setLoadingFileCount(undefined);
    setLoadingSample(false);
  }, []);

  const restoreFromSnapshot = useCallback(
    async (snapshot: LaserProjectV1) => {
      await beginLoading({ sample: snapshot.source.kind === "sample" });

      try {
        if (snapshot.source.kind === "sample") {
          setLoadingPhase("fetchingSamples");
        } else {
          setLoadingPhase("reading");
        }

        const files = await filesFromProjectSource(snapshot.source);
        setLoadingFileCount(files.length);
        const loaded = await loadGerberFiles(files, setLoadingPhase);
        const session = augmentRestoredSessionWithCamPreview(
          loaded,
          restoredSessionFromProject(snapshot, loaded.readResult.layers),
        );
        applyRestoredSession(loaded, session, snapshot.source);
      } catch (err) {
        setError(
          err instanceof Error ? translateError(err.message, t) : t("errors.loadProject"),
        );
      } finally {
        endLoading();
      }
    },
    [applyRestoredSession, beginLoading, endLoading, t],
  );

  const opSession = useCallback(
    (op: OperationKind): OperationSessionState => {
      const preview = previews[op];
      if (preview) {
        return {
          settings: preview.settings,
          layerId: preview.layerId,
          showHatch: preview.showHatch,
          job: preview.job,
          engraveLineCount: preview.engraveLineCount,
          chainCount: preview.chainCount,
          ringCount: preview.ringCount,
          displayChains: [],
          geometryFingerprint: preview.geometryFingerprint,
        };
      }
      const init = initialOps[op];
      return {
        settings: init?.settings ?? DEFAULT_EXPOSURE_SETTINGS,
        layerId: init?.layerId ?? null,
        showHatch: init?.showHatch ?? false,
        job: init?.job ?? null,
        engraveLineCount: init?.engraveLineCount ?? 0,
        chainCount: init?.chainCount ?? 0,
        ringCount: init?.ringCount ?? 0,
        displayChains: [],
        geometryFingerprint: init?.geometryFingerprint ?? null,
      };
    },
    [previews, initialOps],
  );

  const buildSnapshot = useCallback((): LaserProjectV1 | null => {
    if (!projectSource) {
      return null;
    }

    return buildProjectSnapshot({
      source: projectSource,
      viewMode,
      visibleLayerIds,
      selectedLayerId,
      layerOpacities,
      layerColors,
      displayUnit,
      gridStep,
      gridStyle,
      flipHorizontal,
      viewerTool,
      activeOperation: activeOp,
      operations: {
        exposure: opSession("exposure"),
        mill: opSession("mill"),
      },
    });
  }, [
    projectSource,
    viewMode,
    visibleLayerIds,
    selectedLayerId,
    layerOpacities,
    layerColors,
    displayUnit,
    gridStep,
    gridStyle,
    flipHorizontal,
    viewerTool,
    activeOp,
    opSession,
  ]);

  const loadFiles = useCallback(
    async (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) {
        return;
      }

      const files = [...fileList];
      await beginLoading({ sample: false, fileCount: files.length });

      try {
        const source = await readFilesAsSource(files);
        const loaded = await loadGerberFiles(files, setLoadingPhase);
        applyLoadedProject(loaded);
        setProjectSource(source);
      } catch (err) {
        setError(
          err instanceof Error ? translateError(err.message, t) : t("errors.loadGerber"),
        );
      } finally {
        endLoading();
      }
    },
    [applyLoadedProject, beginLoading, endLoading, t],
  );

  const loadSample = useCallback(
    async (sampleId: string) => {
      await beginLoading({ sample: true });

      try {
        setLoadingPhase("fetchingSamples");
        const files = await fetchSampleFiles(sampleId);
        setLoadingFileCount(files.length);
        const loaded = await loadGerberFiles(files, setLoadingPhase);
        applyLoadedProject(loaded);
        setProjectSource({ kind: "sample", id: sampleId });
      } catch (err) {
        setError(
          err instanceof Error ? translateError(err.message, t) : t("errors.loadSample"),
        );
      } finally {
        endLoading();
      }
    },
    [applyLoadedProject, beginLoading, endLoading, t],
  );

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const saved = await loadAutosave();
        if (!cancelled && saved) {
          await restoreFromSnapshot(saved);
        }
      } catch {
        // Ignore corrupt autosave.
      } finally {
        if (!cancelled) {
          skipPersistRef.current = false;
          setBootstrapping(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [restoreFromSnapshot]);

  useEffect(() => {
    void refreshRecents();
  }, [refreshRecents]);

  useEffect(() => {
    if (skipPersistRef.current || bootstrapping || loading || !project || !projectSource) {
      return;
    }

    const timer = window.setTimeout(() => {
      const snapshot = buildSnapshot();
      if (!snapshot) {
        return;
      }
      void saveAutosave(snapshot);

      const id = projectSourceKey(snapshot.source);
      let thumbnail: string | undefined;
      if (recentThumbRef.current?.id === id) {
        thumbnail = recentThumbRef.current.data;
      } else {
        const data = renderProjectThumbnail(project, viewMode, visibleLayerIds) ?? undefined;
        if (data) {
          recentThumbRef.current = { id, data };
          thumbnail = data;
        }
      }

      void upsertRecentProject({
        id,
        name: projectDisplayName(snapshot.source),
        snapshot,
        layerCount: project.readResult.layers.length,
        thumbnail,
      }).then(refreshRecents);
    }, 800);

    return () => window.clearTimeout(timer);
  }, [
    bootstrapping,
    loading,
    project,
    projectSource,
    buildSnapshot,
    viewMode,
    visibleLayerIds,
    projectDisplayName,
    refreshRecents,
  ]);

  const boardScene = useMemo(() => {
    if (!project) {
      return null;
    }

    const exposureLayerId = activePreview?.layerId ?? null;
    const opacities =
      showHatch && exposureLayerId
        ? {
            ...layerOpacities,
            [exposureLayerId]: Math.min(layerOpacities[exposureLayerId] ?? 100, 40),
          }
        : layerOpacities;

    return buildBoardScene(project, viewMode, visibleLayerIds, opacities, layerColors);
  }, [
    project,
    viewMode,
    visibleLayerIds,
    layerOpacities,
    layerColors,
    showHatch,
    activePreview?.layerId,
  ]);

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
  const liveRunActive =
    displayChains.length > 0 &&
    (liveStreamUi ||
      machineStatus.streaming ||
      (machineStatus.progressTotal > 0 &&
        machineStatus.progressSent < machineStatus.progressTotal));

  const camOverlayVisible =
    workspaceMode !== "board" &&
    showHatch &&
    !camSimActive &&
    !liveRunActive &&
    displayChains.length > 0;

  const machineOverlay = useMemo<{
    head: [number, number] | null;
    area: [number, number, number, number] | null;
    zero: [number, number] | null;
  }>(() => {
    const empty = { head: null, area: null, zero: null };
    if (!job || displayChains.length === 0 || !project) {
      return empty;
    }

    const units = project.sourceUnits;
    const origin = activePreview?.settings.origin;
    // Live placeX/Y from settings so panel edits and Alt-drag move the bed
    // immediately — G-code catches up on the next regenerate.
    const overlayJob =
      job.originAnchorMm && origin?.mode === "absolute"
        ? {
            ...job,
            originAnchorMm: {
              ...job.originAnchorMm,
              placeX: origin.placeX,
              placeY: origin.placeY,
            },
          }
        : job;

    const zero = jobMmToDisplay(0, 0, overlayJob, displayChains, units);
    if (!zero) {
      return empty;
    }

    let area: [number, number, number, number] | null = null;
    const wa = machineStatus.workAreaMm;
    if (wa) {
      const a0 = jobMmToDisplay(0, 0, overlayJob, displayChains, units);
      const a1 = jobMmToDisplay(wa.width, wa.height, overlayJob, displayChains, units);
      if (a0 && a1) {
        area = [
          Math.min(a0[0], a1[0]),
          Math.min(a0[1], a1[1]),
          Math.max(a0[0], a1[0]),
          Math.max(a0[1], a1[1]),
        ];
      }
    }

    let head: [number, number] | null = null;
    if (liveRunActive) {
      // Toolhead during live run is driven from streamed G-code in BoardViewer
      // (wpos is not polled while commandBusy / streaming).
    }
    // Idle: only work-zero crosshair — do not park a cutter disc on the board corner.

    return { head, area, zero };
  }, [
    job,
    displayChains,
    project,
    machineStatus.workAreaMm,
    liveRunActive,
    activePreview?.settings.origin,
  ]);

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

  function toggleLayerVisibility(layerId: string) {
    setVisibleLayerIds((prev) => {
      const next = new Set(prev);
      if (next.has(layerId)) {
        next.delete(layerId);
      } else {
        next.add(layerId);
      }
      return next;
    });
  }

  function showAllLayers() {
    if (!project) {
      return;
    }
    setVisibleLayerIds(new Set(project.readResult.layers.map((layer) => layer.id)));
  }

  function hideAllLayers() {
    setVisibleLayerIds(new Set());
  }

  function selectLayer(layerId: string) {
    setSelectedLayerId(layerId);
    const layer = project?.readResult.layers.find((item) => item.id === layerId);
    if (!layer) {
      return;
    }

    const nextView = viewModeForLayerSide(layer);
    if (nextView) {
      setViewMode(nextView);
    }

    if (isGcodeLayer(layer)) {
      if (layer.type === "outline" || layer.type === "drill") {
        setActiveOp("mill");
      } else {
        setActiveOp("exposure");
      }
    }
  }

  function setLayerOpacity(layerId: string, opacity: number) {
    setLayerOpacities((prev) => ({ ...prev, [layerId]: opacity }));
  }

  function setLayerColor(layerId: string, color: string) {
    setLayerColors((prev) => ({ ...prev, [layerId]: color.toLowerCase() }));
  }

  function resetLayerColor(layerId: string) {
    setLayerColors((prev) => {
      if (!(layerId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[layerId];
      return next;
    });
  }

  async function handleSaveProject() {
    const snapshot = buildSnapshot();
    if (!snapshot) {
      setError(t("errors.noProjectSource"));
      return;
    }

    try {
      await saveProjectFile(snapshot);
      setFlashMessage(t("project.saved"));
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? translateError(err.message, t) : t("errors.saveProject"),
      );
    }
  }

  async function handleOpenProject() {
    try {
      if (isTauri()) {
        const json = await readProjectFileFromDisk();
        if (!json) {
          return;
        }
        skipPersistRef.current = true;
        await restoreFromSnapshot(parseProjectFile(json));
        skipPersistRef.current = false;
        return;
      }

      projectInputRef.current?.click();
    } catch (err) {
      skipPersistRef.current = false;
      setError(
        err instanceof Error ? translateError(err.message, t) : t("errors.loadProject"),
      );
    }
  }

  async function handleProjectFileInput(fileList: FileList | null) {
    const file = fileList?.[0];
    if (!file) {
      return;
    }

    try {
      skipPersistRef.current = true;
      await restoreFromSnapshot(parseProjectFile(await file.text()));
      skipPersistRef.current = false;
    } catch (err) {
      skipPersistRef.current = false;
      setError(
        err instanceof Error ? translateError(err.message, t) : t("errors.loadProject"),
      );
    }
  }

  async function handleOpenRecent(id: string) {
    try {
      const snapshot = await getRecentSnapshot(id);
      if (!snapshot) {
        await removeRecentProject(id);
        await refreshRecents();
        return;
      }
      recentThumbRef.current = null;
      skipPersistRef.current = true;
      await restoreFromSnapshot(snapshot);
      skipPersistRef.current = false;
    } catch (err) {
      skipPersistRef.current = false;
      setError(
        err instanceof Error ? translateError(err.message, t) : t("errors.loadProject"),
      );
    }
  }

  async function handleRemoveRecent(id: string) {
    try {
      await removeRecentProject(id);
      await refreshRecents();
    } catch {
      // Ignore failures removing a recent entry.
    }
  }

  function handleNewProject() {
    skipPersistRef.current = true;
    setProject(null);
    setProjectSource(null);
    setVisibleLayerIds(new Set());
    setSelectedLayerId(null);
    setLayerOpacities({});
    setLayerColors({});
    setActiveOp("exposure");
    setWorkspaceMode("path");
    setInitialOps({ exposure: undefined, mill: undefined });
    setWorkspaceEpoch((n) => n + 1);
    resetSharedSession();
    setViewMode("top");
    setDisplayUnit("mm");
    setGridStep(defaultGridStep("mm"));
    setFlipHorizontal(false);
    setViewerTool("pan");
    setError(null);
    void clearAutosave().finally(() => {
      skipPersistRef.current = false;
    });
  }

  function handleUnitChange(unit: DisplayUnit) {
    if (unit === displayUnit) {
      return;
    }
    const stepMm = toMm(gridStep, displayUnit);
    setDisplayUnit(unit);
    const nextStep = fromMm(stepMm, unit);
    const options = GRID_STEP_OPTIONS[unit];
    const closest = options.reduce((best, option) =>
      Math.abs(option - nextStep) < Math.abs(best - nextStep) ? option : best,
    );
    setGridStep(closest);
  }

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

  const handleViewerActions = useCallback((actions: ViewerActions) => {
    viewerActionsRef.current = actions;
  }, []);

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

  const renderWorkspace = (op: OperationKind) =>
    project ? (
      <OperationWorkspace
        key={`${op}-${workspaceEpoch}`}
        kind={op}
        project={project}
        viewMode={viewMode}
        onRequestViewMode={setViewMode}
        tool={getAssignedProfile(profilesData, op).tool}
        active={activeOp === op}
        simOpen={simOpen}
        camDisabled={machineBusy}
        panelLayerId={selectedLayerId}
        onStartSim={handleStartSim}
        onGoToMachine={() => void handleSendToMachine()}
        onSendAndRun={() => void handleSendAndRun()}
        onSendToSd={handleSendToSd}
        machineConnected={machineStatus.connected}
        sendStatus={sdUploadStatus}
        onPreview={handlePreview}
        onError={setError}
        initial={initialOps[op]}
        onRegisterPlacement={activeOp === op ? handleRegisterPlacement : undefined}
      />
    ) : null;

  useEffect(() => {
    if (!isTauri()) {
      return;
    }
    void syncNativeAppMenu({
      t,
      loading: loading || bootstrapping,
      hasProject: project !== null,
      recentProjects,
      samples: sampleProjects,
      actions: {
        openGerbers: () => fileInputRef.current?.click(),
        openProject: () => void handleOpenProject(),
        saveProject: () => void handleSaveProject(),
        newProject: handleNewProject,
        openRecent: (id) => void handleOpenRecent(id),
        loadSample: (sampleId) => void loadSample(sampleId),
        openAppSettings: () => setAppSettingsOpen(true),
      },
    }).catch((err) => {
      console.warn("Failed to sync native app menu:", err);
    });
  }, [
    t,
    locale,
    loading,
    bootstrapping,
    project,
    recentProjects,
    sampleProjects,
  ]);

  return (
    <main className="app-shell">
      <AppToolbar
        loading={loading || bootstrapping}
        hasProject={project !== null}
        samples={sampleProjects}
        recentProjects={recentProjects}
        gridStep={gridStep}
        gridStyle={gridStyle}
        displayUnit={displayUnit}
        onOpen={() => fileInputRef.current?.click()}
        onGoHome={handleNewProject}
        onLoadSample={(sampleId) => void loadSample(sampleId)}
        onOpenRecent={(id) => void handleOpenRecent(id)}
        onSaveProject={() => void handleSaveProject()}
        onOpenProject={() => void handleOpenProject()}
        onNewProject={handleNewProject}
        onGridStepChange={setGridStep}
        onGridStyleChange={setGridStyle}
        onUnitChange={handleUnitChange}
        workspaceMode={workspaceMode}
        onWorkspaceModeChange={setWorkspaceMode}
        leftPanelCollapsed={leftPanelCollapsed}
        rightPanelCollapsed={rightPanelCollapsed}
        terminalCollapsed={terminalCollapsed}
        onLeftPanelToggle={() => setLeftPanelCollapsed((prev) => !prev)}
        onRightPanelToggle={() => setRightPanelCollapsed((prev) => !prev)}
        onTerminalToggle={() => setTerminalCollapsed((prev) => !prev)}
        onOpenAppSettings={() => setAppSettingsOpen(true)}
        useNativeFileMenu={isTauri()}
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        hidden
        accept=".gbr,.gtl,.gbl,.gko,.gts,.gbs,.gto,.gbo,.drl,.GTL,.GBL,.GKO,.GTS,.GBS,.GTO,.GBO,.DRL"
        onChange={(event) => void loadFiles(event.target.files)}
      />
      <input
        ref={projectInputRef}
        type="file"
        hidden
        accept=".json,.gerber-expose.json,application/json"
        onChange={(event) => {
          void handleProjectFileInput(event.target.files);
          event.target.value = "";
        }}
      />

      {error ? <div className="error-banner">{error}</div> : null}

      {loading || bootstrapping ? (
        <LoadingSplash
          phase={loadingPhase}
          fileCount={loadingFileCount}
          sampleLoad={loadingSample}
        />
      ) : null}

      {!project && !bootstrapping && !loading ? (
        <StartScreen
          loading={loading}
          samples={sampleProjects}
          recentProjects={recentProjects}
          onFiles={(files) => void loadFiles(files)}
          onLoadSample={(sampleId) => void loadSample(sampleId)}
          onOpenRecent={(id) => void handleOpenRecent(id)}
          onRemoveRecent={(id) => void handleRemoveRecent(id)}
          onOpenProject={() => void handleOpenProject()}
        />
      ) : project ? (
        <div className="workspace-stack">
          <div className="workspace">
            <ResizablePanel
              side="left"
              title={workspaceMode === "run" ? t("machine.filesTitle") : t("panels.layers")}
              defaultWidth={300}
              collapsed={leftPanelCollapsed}
            >
              <div hidden={workspaceMode === "run"} className="left-panel-slot">
                <LayerPanel
                  layers={project.readResult.layers}
                  visibleLayerIds={visibleLayerIds}
                  selectedLayerId={selectedLayerId}
                  exposureLayerId={previews[activeOp]?.layerId ?? null}
                  layerOpacities={layerOpacities}
                  layerColors={layerColors}
                  onToggleVisibility={toggleLayerVisibility}
                  onShowAll={showAllLayers}
                  onHideAll={hideAllLayers}
                  onSelectLayer={selectLayer}
                  onOpacityChange={setLayerOpacity}
                  onColorChange={setLayerColor}
                  onColorReset={resetLayerColor}
                />
              </div>
              <div hidden={workspaceMode !== "run"} className="left-panel-slot">
                <MachineFilesPanel
                  files={gcodeFiles}
                  selectedId={selectedGcodeId}
                  disabled={machineBusy}
                  jobBinding={jobBinding}
                  sdBinding={sdBinding}
                  sdGrblState={machineStatus.grblState?.toLowerCase().split(":")[0] ?? null}
                  sdControllerActive={machineStatus.sdActive}
                  pendingSdUpload={pendingSdUpload}
                  onSdUploadDone={() => setPendingSdUpload(null)}
                  onSdStatus={setSdUploadStatus}
                  onSdProgress={setSdUploadProgress}
                  onSelect={(id) => void selectMachineGcode(id)}
                  onDelete={(id) => void handleDeleteGcodeFile(id)}
                />
              </div>
            </ResizablePanel>

            <section className="center-stage">
              <div className="center-stage__viewer">
                <div className="viewer-islands-bar viewer-islands-bar--top">
                  <ViewerToolsIsland
                    onFitView={() => viewerActionsRef.current?.fitView()}
                    onResetView={() => viewerActionsRef.current?.resetView()}
                    flipHorizontal={flipHorizontal}
                    onFlipHorizontalChange={setFlipHorizontal}
                  />
                </div>
                {(camSimActive || liveRunActive) && showGcodeMinimap && job ? (
                  <GcodeSimMinimap ref={gcodeMinimapRef} job={job} />
                ) : null}
                <BoardViewer
                  boardScene={boardScene}
                  camChains={displayChains}
                  camOverlayVisible={camOverlayVisible}
                  camSimActive={camSimActive}
                  liveExecutionActive={liveRunActive}
                  liveExecutionProgressRef={liveExecutionProgressRef}
                  liveExecutionStreamingRef={liveExecutionStreamingRef}
                  liveExecutionSentRef={liveExecutionSentRef}
                  liveExecutionTickRef={liveExecutionTickRef}
                  camSimPlaying={simPlaying}
                  camSimProgress={simProgress}
                  camSimSpeed={simSpeed}
                  camSimFeedRate={feedRate}
                  camSimLengthMm={engraveLengthMm}
                  camSimDurationSec={simDurationSec}
                  camSimMotion={simMotion}
                  camJob={job}
                  camSimUiRef={camSimUiRef}
                  gcodeSimMapRef={gcodeSimMapRef}
                  onCamSimComplete={handleCamSimComplete}
                  camSpotDiameterSource={camSpotDiameterSource}
                  camToolDiameterSource={camToolDiameterSource}
                  camDrillMode={camDrillMode}
                  headMarkerSource={machineOverlay.head}
                  workAreaSource={machineOverlay.area}
                  workZeroSource={machineOverlay.zero}
                  camSimShowHead
                  viewMode={viewMode}
                  viewBox={project.viewBox}
                  sourceUnits={project.sourceUnits}
                  unit={displayUnit}
                  gridStep={gridStep}
                  gridStyle={gridStyle}
                  flipHorizontal={flipHorizontal}
                  viewerTool={viewerTool}
                  placementActive={
                    (activePreview?.settings.origin?.mode ?? "current") === "absolute"
                  }
                  placeX={activePreview?.settings.origin?.placeX ?? 0}
                  placeY={activePreview?.settings.origin?.placeY ?? 0}
                  onPlacementChange={handlePlacementChange}
                  onPlacementCommit={handlePlacementCommit}
                  onStatusChange={handleViewerStatus}
                  onRegisterActions={handleViewerActions}
                />
                <div className="viewer-islands-bar">
                  <ViewSideIsland viewMode={viewMode} onViewModeChange={setViewMode} />
                  {liveRunActive ? (
                    <LiveRunIsland
                      progress={
                        machineStatus.progressTotal > 0
                          ? machineStatus.progressSent / machineStatus.progressTotal
                          : 0
                      }
                      durationSec={simDurationSec > 0 ? simDurationSec : 0}
                      paused={Boolean(jobBinding?.paused)}
                      canPause={Boolean(jobBinding?.canPause)}
                      pauseDisabled={!jobBinding || jobBinding.pauseDisabled}
                      onPauseResume={() => jobBinding?.onPauseResume()}
                      stopDisabled={!jobBinding || jobBinding.stopDisabled}
                      onStop={() => jobBinding?.onStop()}
                      canEmergencyStop={Boolean(jobBinding?.canEmergencyStop)}
                      emergencyStopDisabled={!jobBinding || jobBinding.emergencyStopDisabled}
                      onEmergencyStop={() => jobBinding?.onEmergencyStop()}
                      showMinimap={showGcodeMinimap}
                      onToggleMinimap={() => setShowGcodeMinimap((prev) => !prev)}
                    />
                  ) : camSimActive ? (
                    <ExposureSimIsland
                      ref={exposureSimRef}
                      playing={simPlaying}
                      progress={simProgress}
                      speed={simSpeed}
                      engraveLengthMm={engraveLengthMm}
                      feedRate={feedRate}
                      simDurationSec={simDurationSec}
                      isDrillMode={activeOp === "mill" && millLayerType === "drill"}
                      isOutlineMode={activeOp === "mill" && millLayerType === "outline"}
                      disabled={previewStale || generatingExposure}
                      onPlayPause={handleSimPlayPause}
                      onReset={handleSimReset}
                      onProgressChange={handleSimProgressChange}
                      onSpeedChange={setSimSpeed}
                      onClose={handleCloseSim}
                      showMinimap={showGcodeMinimap}
                      onToggleMinimap={() => setShowGcodeMinimap((prev) => !prev)}
                    />
                  ) : null}
                </div>
              </div>
            </section>

            <ResizablePanel
              side="right"
              title={workspaceMode === "run" ? t("panels.machine") : t("panels.operation")}
              defaultWidth={340}
              collapsed={rightPanelCollapsed}
            >
              <div
                className="right-panel right-panel--machine"
                hidden={workspaceMode !== "run"}
                aria-hidden={workspaceMode !== "run"}
              >
                <MachinePanel
                  profilesData={profilesData}
                  onProfilesChange={persistProfiles}
                  profileId={profilesData.assignments[activeOp]}
                  onSelectProfile={(id) => assignProfile(activeOp, id)}
                  panelActive
                  consoleRef={machineConsoleRef}
                  onTerminalBinding={handleTerminalBinding}
                  onJobBinding={handleJobBinding}
                  onSdBinding={handleSdBinding}
                  onStatusChange={(snapshot) => handleMachineStatus(activeOp, snapshot)}
                  onStreamUiFrame={(progress, streaming) =>
                    handleStreamUiFrame(activeOp, progress, streaming)
                  }
                  sharedWarning={sharedProfileWarning}
                />
              </div>
              <div
                className="right-panel"
                hidden={workspaceMode === "run"}
                aria-hidden={workspaceMode === "run"}
              >
                <OperationModePicker value={activeOp} onChange={setActiveOp} disabled={machineBusy} />
                <div className="right-panel__content">
                  <p className="board-mode-hint" hidden={workspaceMode !== "board"}>
                    {t("exposure.boardModeHint")}
                  </p>
                  <div className="right-panel__cam" hidden={workspaceMode === "board"}>
                    {OPERATION_KINDS.map((op) => (
                      <div
                        key={op}
                        className="right-panel__workspace"
                        hidden={activeOp !== op}
                        aria-hidden={activeOp !== op}
                      >
                        {renderWorkspace(op)}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </ResizablePanel>
          </div>

          <MachineTerminalDock
            consoleRef={machineConsoleRef}
            binding={terminalBinding}
            collapsed={terminalCollapsed}
            height={terminalHeight}
            onHeightChange={setTerminalHeight}
          />

          <MachineBar
            chip={machineChip}
            streaming={Boolean(jobBinding?.streaming || machineStatus.streaming)}
            paused={Boolean(jobBinding?.paused)}
            canPause={Boolean(jobBinding?.canPause)}
            pauseDisabled={!jobBinding || jobBinding.pauseDisabled}
            stopDisabled={!jobBinding || jobBinding.stopDisabled}
            canEmergencyStop={Boolean(jobBinding?.canEmergencyStop)}
            emergencyStopDisabled={!jobBinding || jobBinding.emergencyStopDisabled}
            jobLabel={selectedGcodeMeta?.name ?? null}
            progressPercent={
              machineStatus.streaming && machineStatus.progressTotal > 0
                ? Math.min(
                    100,
                    Math.round((machineStatus.progressSent / machineStatus.progressTotal) * 100),
                  )
                : null
            }
            onPauseResume={() => jobBinding?.onPauseResume()}
            onStop={() => jobBinding?.onStop()}
            onEmergencyStop={() => jobBinding?.onEmergencyStop()}
            onFocusRun={() => setWorkspaceMode("run")}
          />
        </div>
      ) : null}

      {appSettingsOpen ? (
        <AppSettingsModal
          onClose={() => setAppSettingsOpen(false)}
          onStoragePathChange={() => {
            setSelectedGcodeId(null);
            void refreshGcodeFiles();
          }}
        />
      ) : null}

      <AppStatusBar
        unit={displayUnit}
        cursor={viewerCursor}
        zoom={project ? viewerZoom : 100}
        workspaceMode={project ? workspaceMode : "path"}
        hasProject={project !== null}
        machineLine={machineFooterLine}
        message={
          loading || bootstrapping
            ? t(`load.${loadingPhase}`)
            : generatingExposure || previewStale
              ? t("exposure.generatingGcode")
              : flashMessage
                ? flashMessage
                : project
                  ? t("common.ready")
                  : t("status.dropHint")
        }
      />

      {sdUploadStatus ? (
        <div className="upload-toast">
          <div className="upload-toast__row">
            <span className="cam-panel__spinner" aria-hidden />
            <span className="upload-toast__label">{sdUploadStatus}</span>
            {sdUploadProgress !== null ? (
              <span className="upload-toast__pct">{Math.round(sdUploadProgress * 100)}%</span>
            ) : null}
          </div>
          {sdUploadProgress !== null ? (
            <div className="upload-toast__bar">
              <div
                className="upload-toast__fill"
                style={{ width: `${Math.round(sdUploadProgress * 100)}%` }}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </main>
  );
}

export default App;

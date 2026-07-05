import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { isTauri } from "@tauri-apps/api/core";
import "./App.css";
import { AppStatusBar } from "./components/AppStatusBar";
import { AppToolbar } from "./components/AppToolbar";
import { BoardPropertiesPanel } from "./components/BoardPropertiesPanel";
import { BoardViewer, type ViewerActions } from "./components/BoardViewer";
import { ExposureSimIsland, type ExposureSimIslandHandle } from "./components/ExposureSimIsland";
import { GcodeSimMinimap, type GcodeSimMinimapHandle } from "./components/GcodeSimMinimap";
import { LayerPanel } from "./components/LayerPanel";
import { LoadingSplash, type LoadingPhase } from "./components/LoadingSplash";
import type { MachineConsoleHandle } from "./components/MachineConsole";
import {
  MachineTerminalDock,
  type MachineTerminalBinding,
} from "./components/MachineTerminalDock";
import {
  OperationWorkspace,
  type OperationInitialState,
  type OperationPreviewSnapshot,
} from "./components/OperationWorkspace";
import { ResizablePanel } from "./components/ResizablePanel";
import { RightDock } from "./components/RightDock";
import { StartScreen } from "./components/StartScreen";
import { ViewSideIsland } from "./components/ViewSideIsland";
import { ViewerToolsIsland, type ViewerTool } from "./components/ViewerToolsIsland";
import type { BoardViewMode } from "./lib/viewer/viewMode";
import { DEFAULT_EXPOSURE_SETTINGS } from "./lib/cam/defaultSettings";
import type { EngraveChain } from "./lib/cam/serpentine";
import { formatCount } from "./lib/formatCount";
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
import {
  inferInitialViewMode,
  isGcodeLayer,
  viewModeForLayerSide,
} from "./lib/gerber/exposureLayer";
import { loadGerberFiles } from "./lib/gerber/loadGerber";
import { fetchSampleFiles, listSampleProjects } from "./lib/gerber/loadSamples";
import type { GerberProject } from "./lib/gerber/types";
import { clearAutosave, loadAutosave, saveAutosave } from "./lib/project/autosave";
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
import { buildGcodeSimMap, engraveProgressAtLineCount, type GcodeSimMap } from "./lib/cam/gcodeSimMap";
import type { CamSimUiRefs } from "./lib/viewer/camSimUi";

const EMPTY_CHAINS: EngraveChain[] = [];

type RightTabId = OperationKind | "properties";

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

function App() {
  const { t, locale } = useI18n();
  const sampleProjects = useMemo(() => listSampleProjects(), []);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const projectInputRef = useRef<HTMLInputElement>(null);
  const viewerActionsRef = useRef<ViewerActions | null>(null);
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

  const [profilesData, setProfilesData] = useState<MachineProfilesData>(() =>
    loadMachineProfiles(),
  );
  const [activeTab, setActiveTab] = useState<RightTabId>("exposure");
  const activeOp: OperationKind =
    activeTab === "drill" ? "drill" : activeTab === "outline" ? "outline" : "exposure";

  const [previews, setPreviews] = useState<Record<OperationKind, OperationPreviewSnapshot | null>>(
    { exposure: null, drill: null, outline: null },
  );
  const [machineStatuses, setMachineStatuses] = useState<
    Record<OperationKind, MachineStatusSnapshot>
  >(() => {
    const data = loadMachineProfiles();
    return {
      exposure: machineStatusForProfile(getAssignedProfile(data, "exposure")),
      drill: machineStatusForProfile(getAssignedProfile(data, "drill")),
      outline: machineStatusForProfile(getAssignedProfile(data, "outline")),
    };
  });
  const [initialOps, setInitialOps] = useState<Record<OperationKind, OperationInitialState | undefined>>(
    { exposure: undefined, drill: undefined, outline: undefined },
  );
  const [workspaceEpoch, setWorkspaceEpoch] = useState(0);

  const [simOpen, setSimOpen] = useState(false);
  const [simPlaying, setSimPlaying] = useState(false);
  const [simProgress, setSimProgress] = useState(0);
  const [simSpeed, setSimSpeed] = useState(10);
  const [showGcodeMinimap, setShowGcodeMinimap] = useState(false);
  const [flashMessage, setFlashMessage] = useState<string | null>(null);
  const machineConsoleRef = useRef<MachineConsoleHandle>(null);
  const [leftPanelCollapsed, setLeftPanelCollapsed] = useState(false);
  const [rightPanelCollapsed, setRightPanelCollapsed] = useState(false);
  const [terminalCollapsed, setTerminalCollapsed] = useState(false);
  const [terminalHeight, setTerminalHeight] = useState(200);
  const [terminalBinding, setTerminalBinding] = useState<MachineTerminalBinding | null>(null);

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
  const pendingMachineStatusRef = useRef<Partial<Record<OperationKind, MachineStatusSnapshot>>>({});
  const machineStatusFlushRef = useRef<number | null>(null);
  const liveExecutionProgressRef = useRef(0);
  const liveExecutionTickRef = useRef<(() => void) | null>(null);

  // ── Derived: active operation drives the shared viewer / simulation ─────────
  const activePreview = previews[activeOp];
  const displayChains = activePreview?.displayChains ?? EMPTY_CHAINS;
  const job = activePreview?.job ?? null;
  const showHatch = activePreview?.showHatch ?? false;
  const camDrillMode = activePreview?.drillMode ?? false;
  const previewStale = activePreview?.previewStale ?? false;
  const generatingExposure = activePreview?.generating ?? false;
  const engraveLengthMm = activePreview?.engraveLengthMm ?? 0;
  const simDurationSec = activePreview?.simDurationSec ?? 0;
  const simMotion = activePreview?.simMotion ?? null;
  const feedRate = activePreview?.feedRate ?? DEFAULT_EXPOSURE_SETTINGS.feedRate;
  const camSpotDiameterSource = activePreview?.spotDiameterSource;
  const camToolDiameterSource = activePreview?.toolDiameterSource;
  const machineStatus = machineStatuses[activeOp];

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

  const applyLiveExecutionProgress = useCallback(
    (progress: MachineStreamProgress | null, streaming: boolean) => {
      if (streaming && progress && progress.total > 0) {
        const map = gcodeSimMapRef.current;
        liveExecutionProgressRef.current = map
          ? engraveProgressAtLineCount(map, progress.sent)
          : Math.min(1, progress.sent / progress.total);
      } else if (!streaming) {
        liveExecutionProgressRef.current = 0;
      }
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
    },
    [activeOp, applyLiveExecutionProgress],
  );

  const handleMachineStatus = useCallback(
    (op: OperationKind, snapshot: MachineStatusSnapshot) => {
      pendingMachineStatusRef.current[op] = snapshot;

      if (machineStatusFlushRef.current !== null) {
        return;
      }
      machineStatusFlushRef.current = requestAnimationFrame(() => {
        machineStatusFlushRef.current = null;
        const pending = pendingMachineStatusRef.current;
        const pendingOps = Object.keys(pending) as OperationKind[];

        setMachineStatuses((prev) => {
          let next: Record<OperationKind, MachineStatusSnapshot> | null = null;
          for (const key of pendingOps) {
            const update = pending[key];
            if (!update) {
              continue;
            }
            const cur = prev[key];
            const sameWpos =
              cur?.wpos === update.wpos ||
              (cur?.wpos != null &&
                update.wpos != null &&
                cur.wpos[0] === update.wpos[0] &&
                cur.wpos[1] === update.wpos[1] &&
                cur.wpos[2] === update.wpos[2]);
            if (
              cur &&
              cur.connected === update.connected &&
              cur.port === update.port &&
              cur.streaming === update.streaming &&
              cur.progressSent === update.progressSent &&
              cur.progressTotal === update.progressTotal &&
              cur.grblState === update.grblState &&
              sameWpos
            ) {
              continue;
            }
            if (!next) {
              next = { ...prev };
            }
            next[key] = update;
          }
          return next ?? prev;
        });

        pendingMachineStatusRef.current = {};
      });
    },
    [activeOp],
  );

  useEffect(() => {
    return () => {
      if (machineStatusFlushRef.current !== null) {
        cancelAnimationFrame(machineStatusFlushRef.current);
      }
    };
  }, []);

  const terminalBindingsRef = useRef<Partial<Record<OperationKind, MachineTerminalBinding>>>({});

  const handleTerminalBinding = useCallback(
    (op: OperationKind, binding: MachineTerminalBinding | null) => {
      if (binding) {
        terminalBindingsRef.current[op] = binding;
      } else {
        delete terminalBindingsRef.current[op];
      }
      setTerminalBinding(terminalBindingsRef.current[activeOp] ?? null);
    },
    [activeOp],
  );

  useEffect(() => {
    setTerminalBinding(terminalBindingsRef.current[activeOp] ?? null);
  }, [activeOp]);

  useEffect(() => {
    if (machineStatus.streaming) {
      setTerminalCollapsed(false);
    }
  }, [machineStatus.streaming]);

  const handlePreview = useCallback((snapshot: OperationPreviewSnapshot) => {
    setPreviews((prev) => ({ ...prev, [snapshot.op]: snapshot }));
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
    setPreviews({ exposure: null, drill: null, outline: null });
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
      setViewMode(session.viewMode);
      setDisplayUnit(session.displayUnit);
      setGridStep(session.gridStep);
      setGridStyle(session.gridStyle);
      setFlipHorizontal(session.flipHorizontal);
      setViewerTool(session.viewerTool);
      setActiveTab(session.activeOperation);
      setInitialOps({
        exposure: session.operations.exposure,
        drill: session.operations.drill,
        outline: session.operations.outline,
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

      const initialView = inferInitialViewMode(
        loaded.readResult.layers,
        loaded.readResult.layers[0]?.id,
      );
      setViewMode(initialView);
      setActiveTab("exposure");
      setInitialOps({ exposure: undefined, drill: undefined, outline: undefined });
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
      displayUnit,
      gridStep,
      gridStyle,
      flipHorizontal,
      viewerTool,
      activeOperation: activeOp,
      operations: {
        exposure: opSession("exposure"),
        drill: opSession("drill"),
        outline: opSession("outline"),
      },
    });
  }, [
    projectSource,
    viewMode,
    visibleLayerIds,
    selectedLayerId,
    layerOpacities,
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

    const exposureLayerId = previews[activeOp]?.layerId ?? null;
    const opacities =
      showHatch && exposureLayerId
        ? {
            ...layerOpacities,
            [exposureLayerId]: Math.min(layerOpacities[exposureLayerId] ?? 100, 40),
          }
        : layerOpacities;

    return buildBoardScene(project, viewMode, visibleLayerIds, opacities);
  }, [project, viewMode, visibleLayerIds, layerOpacities, showHatch, previews, activeOp]);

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
    (machineStatus.streaming ||
      (machineStatus.progressTotal > 0 &&
        machineStatus.progressSent < machineStatus.progressTotal));

  const camOverlayVisible =
    showHatch && !camSimActive && !liveRunActive && displayChains.length > 0;

  const machineOverlay = useMemo<{
    head: [number, number] | null;
    area: [number, number, number, number] | null;
    zero: [number, number] | null;
  }>(() => {
    const empty = { head: null, area: null, zero: null };
    if (!job || displayChains.length === 0) {
      return empty;
    }
    const { minX, minY, maxX, maxY } = job.bounds;
    const w = maxX - minX;
    const h = maxY - minY;
    if (!(w > 0) || !(h > 0)) {
      return empty;
    }
    let dMinX = Infinity;
    let dMinY = Infinity;
    let dMaxX = -Infinity;
    let dMaxY = -Infinity;
    for (const chain of displayChains) {
      for (const [x, y] of chain.points) {
        if (x < dMinX) dMinX = x;
        if (y < dMinY) dMinY = y;
        if (x > dMaxX) dMaxX = x;
        if (y > dMaxY) dMaxY = y;
      }
    }
    if (!Number.isFinite(dMinX)) {
      return empty;
    }
    const map = (wx: number, wy: number): [number, number] => [
      dMinX + ((wx - minX) / w) * (dMaxX - dMinX),
      dMaxY - ((wy - minY) / h) * (dMaxY - dMinY),
    ];

    const zero = map(0, 0);

    let area: [number, number, number, number] | null = null;
    const wa = machineStatus.workAreaMm;
    if (wa) {
      const [ax0, ay0] = map(0, 0);
      const [ax1, ay1] = map(wa.width, wa.height);
      area = [
        Math.min(ax0, ax1),
        Math.min(ay0, ay1),
        Math.max(ax0, ax1),
        Math.max(ay0, ay1),
      ];
    }

    let head: [number, number] | null = null;
    if (liveRunActive) {
      // Head is drawn on the live burn overlay (2D toolpath), not as a separate layer marker.
    } else if (!camSimActive) {
      head = zero;
    }

    return { head, area, zero };
  }, [
    job,
    displayChains,
    machineStatus.workAreaMm,
    liveRunActive,
    camSimActive,
  ]);

  useEffect(() => {
    if (!camSimActive || !showGcodeMinimap || !simMap) {
      return;
    }
    requestAnimationFrame(() => {
      const progress = exposureSimRef.current?.getProgress() ?? simProgress;
      gcodeMinimapRef.current?.reset();
      gcodeMinimapRef.current?.setActiveLine(simMap.lineIndexAtProgress(progress).line);
    });
  }, [camSimActive, showGcodeMinimap, simMap, simProgress]);

  // Close the simulation when the active operation or its job changes.
  useEffect(() => {
    setSimOpen(false);
    setSimPlaying(false);
    setSimProgress(0);
    setShowGcodeMinimap(false);
  }, [activeOp, job]);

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
    setSimOpen(true);
    setSimProgress(0);
    setSimPlaying(true);
  }, [displayChains.length]);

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
      if (layer.type === "outline") {
        setActiveTab("outline");
      } else if (layer.type === "drill") {
        setActiveTab("drill");
      } else {
        setActiveTab("exposure");
      }
    }
  }

  function setLayerOpacity(layerId: string, opacity: number) {
    setLayerOpacities((prev) => ({ ...prev, [layerId]: opacity }));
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
    setActiveTab("exposure");
    setInitialOps({ exposure: undefined, drill: undefined, outline: undefined });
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
      parts.push(machineStatus.grblState);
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

  const renderWorkspace = (op: OperationKind) =>
    project ? (
      <OperationWorkspace
        key={`${op}-${workspaceEpoch}`}
        kind={op}
        project={project}
        viewMode={viewMode}
        onRequestViewMode={setViewMode}
        tool={getAssignedProfile(profilesData, op).tool}
        active={activeOp === op && activeTab === op}
        simOpen={simOpen}
        onStartSim={handleStartSim}
        onPreview={handlePreview}
        onError={setError}
        profilesData={profilesData}
        onProfilesChange={persistProfiles}
        assignedProfileId={profilesData.assignments[op]}
        onAssignProfile={(id) => assignProfile(op, id)}
        onMachineStatus={handleMachineStatus}
        onStreamUiFrame={(progress, streaming) => handleStreamUiFrame(op, progress, streaming)}
        sharedProfileWarning={sharedProfileWarning}
        consoleRef={machineConsoleRef}
        onTerminalBinding={handleTerminalBinding}
        initial={initialOps[op]}
      />
    ) : null;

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
        leftPanelCollapsed={leftPanelCollapsed}
        rightPanelCollapsed={rightPanelCollapsed}
        terminalCollapsed={terminalCollapsed}
        onLeftPanelToggle={() => setLeftPanelCollapsed((prev) => !prev)}
        onRightPanelToggle={() => setRightPanelCollapsed((prev) => !prev)}
        onTerminalToggle={() => setTerminalCollapsed((prev) => !prev)}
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
        <div className="workspace">
          <ResizablePanel
            side="left"
            title={t("panels.layers")}
            defaultWidth={300}
            collapsed={leftPanelCollapsed}
          >
            <LayerPanel
              layers={project.readResult.layers}
              visibleLayerIds={visibleLayerIds}
              selectedLayerId={selectedLayerId}
              exposureLayerId={previews[activeOp]?.layerId ?? null}
              layerOpacities={layerOpacities}
              onToggleVisibility={toggleLayerVisibility}
              onShowAll={showAllLayers}
              onHideAll={hideAllLayers}
              onSelectLayer={selectLayer}
              onOpacityChange={setLayerOpacity}
            />
          </ResizablePanel>

          <section className="center-stage">
            <div className="center-stage__viewer">
              <ViewerToolsIsland
                activeTool={viewerTool}
                onToolChange={setViewerTool}
                onFitView={() => viewerActionsRef.current?.fitView()}
                onResetView={() => viewerActionsRef.current?.resetView()}
                flipHorizontal={flipHorizontal}
                onFlipHorizontalChange={setFlipHorizontal}
              />
              <BoardViewer
              boardScene={boardScene}
              camChains={displayChains}
              camOverlayVisible={camOverlayVisible}
              camSimActive={camSimActive}
              liveExecutionActive={liveRunActive}
              liveExecutionProgressRef={liveExecutionProgressRef}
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
              onStatusChange={handleViewerStatus}
              onRegisterActions={handleViewerActions}
            />
            {camSimActive && job && showGcodeMinimap ? (
              <GcodeSimMinimap ref={gcodeMinimapRef} job={job} />
            ) : null}
            <div className="viewer-islands-bar">
              <ViewSideIsland viewMode={viewMode} onViewModeChange={setViewMode} />
              {camSimActive ? (
                <ExposureSimIsland
                  ref={exposureSimRef}
                  playing={simPlaying}
                  progress={simProgress}
                  speed={simSpeed}
                  engraveLengthMm={engraveLengthMm}
                  feedRate={feedRate}
                  simDurationSec={simDurationSec}
                  isDrillMode={camDrillMode && activeOp === "drill"}
                  isOutlineMode={activeOp === "outline"}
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
            <MachineTerminalDock
              consoleRef={machineConsoleRef}
              binding={terminalBinding}
              streaming={machineStatus.streaming}
              progressSent={machineStatus.progressSent}
              progressTotal={machineStatus.progressTotal}
              collapsed={terminalCollapsed}
              height={terminalHeight}
              onHeightChange={setTerminalHeight}
            />
          </section>

          <ResizablePanel
            side="right"
            title={t("panels.properties")}
            defaultWidth={400}
            collapsed={rightPanelCollapsed}
          >
            <RightDock
              activeId={activeTab}
              onActiveChange={(id) => setActiveTab(id as RightTabId)}
              tabs={[
                {
                  id: "exposure",
                  label: t("exposure.title"),
                  keepMounted: true,
                  content: renderWorkspace("exposure"),
                },
                {
                  id: "drill",
                  label: t("drill.title"),
                  keepMounted: true,
                  content: renderWorkspace("drill"),
                },
                {
                  id: "outline",
                  label: t("outline.title"),
                  keepMounted: true,
                  content: renderWorkspace("outline"),
                },
                {
                  id: "properties",
                  label: t("panels.properties"),
                  content: (
                    <BoardPropertiesPanel
                      project={project}
                      viewMode={viewMode}
                      unit={displayUnit}
                    />
                  ),
                },
              ]}
            />
          </ResizablePanel>
        </div>
      ) : null}

      <AppStatusBar
        unit={displayUnit}
        cursor={viewerCursor}
        zoom={project ? viewerZoom : 100}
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
    </main>
  );
}

export default App;

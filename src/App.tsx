import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { isTauri } from "@tauri-apps/api/core";
import "./App.css";
import { AppStatusBar } from "./components/AppStatusBar";
import { AppToolbar } from "./components/AppToolbar";
import { BoardPropertiesPanel } from "./components/BoardPropertiesPanel";
import { BoardViewer, type ViewerActions } from "./components/BoardViewer";
import { ExposurePanel } from "./components/ExposurePanel";
import { ExposureSimIsland, type ExposureSimIslandHandle } from "./components/ExposureSimIsland";
import { GcodeSimMinimap, type GcodeSimMinimapHandle } from "./components/GcodeSimMinimap";
import { LayerPanel } from "./components/LayerPanel";
import { LoadingSplash, type LoadingPhase } from "./components/LoadingSplash";
import { MachinePanel } from "./components/MachinePanel";
import { ResizablePanel } from "./components/ResizablePanel";
import { RightDock } from "./components/RightDock";
import { StartScreen } from "./components/StartScreen";
import { ViewSideIsland } from "./components/ViewSideIsland";
import { ViewerToolsIsland, type ViewerTool } from "./components/ViewerToolsIsland";
import type { BoardViewMode } from "./lib/viewer/viewMode";
import {
  exposureGeometryFingerprint,
  planExposureFromLayer,
  type ExposurePlanSettings,
} from "./lib/cam/exposure";
import type { EngraveChain } from "./lib/cam/serpentine";
import { DEFAULT_JOB_ORIGIN, type GcodeJob } from "./lib/cam/gcode";
import { formatCount } from "./lib/formatCount";
import {
  DEFAULT_MACHINE_STATUS,
  type MachineStatusSnapshot,
} from "./lib/grbl/machineStatus";
import { getActiveProfile, loadMachineProfiles } from "./lib/machine/profileStore";
import { detectSourceUnits, mmToSourceUnits, sourceUnitsToMm } from "./lib/gerber/sourceUnits";
import { buildBoardScene } from "./lib/viewer/boardScene";
import {
  exposureLayerMatchesView,
  exposableLayers,
  inferInitialViewMode,
  isExposableLayer,
  pickExposureLayerForView,
  pickExposureLayerForViewChange,
  viewModeForLayerSide,
  gcodeFilenameForLayer,
} from "./lib/gerber/exposureLayer";
import { downloadText, loadGerberFiles } from "./lib/gerber/loadGerber";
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
import type { LaserProjectV1, ProjectSource, RestoredSessionUi } from "./lib/project/types";
import {
  defaultGridStep,
  fromMm,
  GRID_STEP_OPTIONS,
  toMm,
  type DisplayUnit,
} from "./lib/viewer/units";
import { DEFAULT_GRID_STYLE, type GridStyle } from "./lib/viewer/gridStyle";
import { translateError, useI18n } from "./i18n";
import { engravePathLength } from "./lib/viewer/camSimulation";
import { buildGcodeSimMap, type GcodeSimMap } from "./lib/cam/gcodeSimMap";
import type { CamSimUiRefs } from "./lib/viewer/camSimUi";

const DEFAULT_SETTINGS: ExposurePlanSettings = {
  linePitch: 0.065,
  autoPitch: true,
  spotDiameterMm: 0.1,
  overlapRatio: 0.3,
  margin: 0,
  fillAlgorithm: "hatch",
  traceOffsetStrategy: "clipper-seam",
  processMode: "engrave",
  clearBorderMm: 1,
  isolationPasses: 4,
  feedRate: 3000,
  laserPower: 800,
  travelFeed: 8000,
  useDynamicPower: false,
  sMax: 1000,
  header: ["G21", "G90", "G94"],
  origin: DEFAULT_JOB_ORIGIN,
  dialect: "grbl",
};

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
  const [exposureLayerId, setExposureLayerId] = useState<string | null>(null);
  const [settings, setSettings] = useState<ExposurePlanSettings>(DEFAULT_SETTINGS);
  const [job, setJob] = useState<GcodeJob | null>(null);
  const [engraveLineCount, setEngraveLineCount] = useState(0);
  const [chainCount, setChainCount] = useState(0);
  const [ringCount, setRingCount] = useState(0);
  const [displayChains, setDisplayChains] = useState<EngraveChain[]>([]);
  const [showHatch, setShowHatch] = useState(false);
  const [simOpen, setSimOpen] = useState(false);
  const [simPlaying, setSimPlaying] = useState(false);
  const [simProgress, setSimProgress] = useState(0);
  const [simSpeed, setSimSpeed] = useState(10);
  const [showGcodeMinimap, setShowGcodeMinimap] = useState(false);
  const [generatingExposure, setGeneratingExposure] = useState(false);
  const [exposureStatus, setExposureStatus] = useState<string | null>(null);
  const [exposureFlash, setExposureFlash] = useState<string | null>(null);
  const [machineStatus, setMachineStatus] = useState<MachineStatusSnapshot>(() => {
    // Seed the bed bounds from the persisted active profile so the table shows
    // in the preview even before the Machine tab (which streams live status) mounts.
    const profile = getActiveProfile(loadMachineProfiles());
    return {
      ...DEFAULT_MACHINE_STATUS,
      workAreaMm:
        profile.workWidthMm > 0 && profile.workHeightMm > 0
          ? { width: profile.workWidthMm, height: profile.workHeightMm }
          : null,
    };
  });
  const [viewMode, setViewMode] = useState<BoardViewMode>("top");
  const [displayUnit, setDisplayUnit] = useState<DisplayUnit>("mm");
  const [gridStep, setGridStep] = useState(defaultGridStep("mm"));
  const [gridStyle, setGridStyle] = useState<GridStyle>(DEFAULT_GRID_STYLE);
  const [viewerCursor, setViewerCursor] = useState<{ x: number; y: number } | null>(null);
  const [viewerZoom, setViewerZoom] = useState(100);
  const [viewerTool, setViewerTool] = useState<ViewerTool>("pan");
  const [flipHorizontal, setFlipHorizontal] = useState(false);
  const lastGeneratedFingerprintRef = useRef<string | null>(null);
  const generateRequestRef = useRef(0);
  const gcodeMinimapRef = useRef<GcodeSimMinimapHandle>(null);
  const exposureSimRef = useRef<ExposureSimIslandHandle>(null);
  const camSimUiRef = useRef<CamSimUiRefs>({});
  const gcodeSimMapRef = useRef<GcodeSimMap | null>(null);

  const exposureGeometryKey = useMemo(() => {
    if (!exposureLayerId) {
      return "";
    }
    // viewMode is part of the geometry: bottom-side mirrors the toolpath.
    return `${exposureGeometryFingerprint(exposureLayerId, settings)}|${viewMode}`;
  }, [exposureLayerId, settings, viewMode]);

  const exposurePreviewStale =
    lastGeneratedFingerprintRef.current !== null &&
    exposureGeometryKey !== "" &&
    lastGeneratedFingerprintRef.current !== exposureGeometryKey;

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

  const applyRestoredSession = useCallback(
    (loaded: GerberProject, session: RestoredSessionUi, source: ProjectSource) => {
      setProject(loaded);
      setProjectSource(source);
      setVisibleLayerIds(session.visibleLayerIds);
      setSelectedLayerId(session.selectedLayerId);
      setLayerOpacities(session.layerOpacities);
      setViewMode(session.viewMode);
      setExposureLayerId(session.exposureLayerId);
      setDisplayUnit(session.displayUnit);
      setGridStep(session.gridStep);
      setGridStyle(session.gridStyle);
      setFlipHorizontal(session.flipHorizontal);
      setShowHatch(session.showHatch);
      setViewerTool(session.viewerTool);
      setSettings({
        ...session.settings,
        origin: session.settings.origin ?? DEFAULT_JOB_ORIGIN,
        dialect: session.settings.dialect ?? "grbl",
      });
      setJob(session.job);
      setEngraveLineCount(session.engraveLineCount);
      setChainCount(session.chainCount);
      setRingCount(session.ringCount);
      setDisplayChains(session.displayChains);
      setSimOpen(false);
      setSimPlaying(false);
      setSimProgress(0);
      setExposureStatus(null);
      setExposureFlash(null);
      lastGeneratedFingerprintRef.current = session.geometryFingerprint;
    },
    [],
  );

  const applyLoadedProject = useCallback((loaded: GerberProject) => {
    setProject(loaded);
    setVisibleLayerIds(new Set(loaded.readResult.layers.map((layer) => layer.id)));
    setSelectedLayerId(loaded.readResult.layers[0]?.id ?? null);
    setLayerOpacities({});

    const initialView = inferInitialViewMode(
      loaded.readResult.layers,
      loaded.readResult.layers[0]?.id,
    );
    setViewMode(initialView);
    setExposureLayerId(pickExposureLayerForView(loaded.readResult.layers, initialView));
    setJob(null);
    setEngraveLineCount(0);
    setChainCount(0);
    setRingCount(0);
    setDisplayChains([]);
    setShowHatch(false);
    setSimOpen(false);
    setSimPlaying(false);
    setSimProgress(0);
    setExposureStatus(null);
    setExposureFlash(null);
    lastGeneratedFingerprintRef.current = null;
  }, []);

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
      exposureLayerId,
      displayUnit,
      gridStep,
      gridStyle,
      flipHorizontal,
      showHatch,
      viewerTool,
      settings,
      job,
      engraveLineCount,
      chainCount,
      ringCount,
      displayChains,
      geometryFingerprint: lastGeneratedFingerprintRef.current,
    });
  }, [
    projectSource,
    viewMode,
    visibleLayerIds,
    selectedLayerId,
    layerOpacities,
    exposureLayerId,
    displayUnit,
    gridStep,
    gridStyle,
    flipHorizontal,
    showHatch,
    viewerTool,
    settings,
    job,
    engraveLineCount,
    chainCount,
    ringCount,
    displayChains,
  ]);

  const loadFiles = useCallback(async (fileList: FileList | null) => {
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
  }, [applyLoadedProject, beginLoading, endLoading, t]);

  const loadSample = useCallback(async (sampleId: string) => {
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
  }, [applyLoadedProject, beginLoading, endLoading, t]);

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

  useEffect(() => {
    if (!project || viewMode === "layers") {
      return;
    }

    setExposureLayerId((current) =>
      pickExposureLayerForViewChange(project.readResult.layers, current, viewMode),
    );
  }, [project, viewMode]);

  const prevExposureLayerIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      prevExposureLayerIdRef.current !== null &&
      prevExposureLayerIdRef.current !== exposureLayerId
    ) {
      setJob(null);
      setEngraveLineCount(0);
      setChainCount(0);
      setRingCount(0);
      setDisplayChains([]);
      setShowHatch(false);
      setSimOpen(false);
      setSimPlaying(false);
      setSimProgress(0);
      setExposureStatus(null);
      setExposureFlash(null);
      lastGeneratedFingerprintRef.current = null;
    }
    prevExposureLayerIdRef.current = exposureLayerId;
  }, [exposureLayerId]);

  const boardScene = useMemo(() => {
    if (!project) {
      return null;
    }

    const opacities =
      showHatch && exposureLayerId
        ? {
            ...layerOpacities,
            [exposureLayerId]: Math.min(layerOpacities[exposureLayerId] ?? 100, 40),
          }
        : layerOpacities;

    return buildBoardScene(project, viewMode, visibleLayerIds, opacities);
  }, [project, viewMode, visibleLayerIds, layerOpacities, showHatch, exposureLayerId]);

  const camSpotDiameterSource = useMemo(() => {
    if (!project) {
      return undefined;
    }
    return mmToSourceUnits(settings.spotDiameterMm, project.sourceUnits);
  }, [project, settings.spotDiameterMm]);

  const engraveLengthMm = useMemo(() => {
    if (!project || displayChains.length === 0) {
      return 0;
    }
    return sourceUnitsToMm(engravePathLength(displayChains), project.sourceUnits);
  }, [project, displayChains]);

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
  const camOverlayVisible = showHatch && !camSimActive && displayChains.length > 0;

  // Live exposure run drives the same burn overlay as the manual simulation,
  // but sourced from real machine progress instead of the playback timer.
  const liveRunActive =
    machineStatus.streaming && machineStatus.progressTotal > 0 && displayChains.length > 0;
  const liveRunProgress = liveRunActive
    ? Math.min(1, machineStatus.progressSent / machineStatus.progressTotal)
    : 0;
  const viewerSimActive = liveRunActive || camSimActive;
  const viewerSimPlaying = liveRunActive ? false : simPlaying;
  const viewerSimProgress = liveRunActive ? liveRunProgress : simProgress;

  // Machine overlay: map work coordinates (mm) onto the board. Work zero sits at
  // the job's bottom-left (job.bounds.min*) and display chains are Y-flipped
  // (flipYChains), so Y maps inverted. Reused for bed bounds, origin and head.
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
    if (liveRunActive && machineStatus.wpos) {
      head = map(machineStatus.wpos[0], machineStatus.wpos[1]);
    } else if (!viewerSimActive) {
      // At rest the head sits at work zero — same as a real machine after zeroing.
      head = zero;
    }
    // During simulation playback the viewer paints the moving head itself.

    return { head, area, zero };
  }, [
    job,
    displayChains,
    machineStatus.workAreaMm,
    machineStatus.wpos,
    liveRunActive,
    viewerSimActive,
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

  const handleGenerate = useCallback(async () => {
    if (!project || !exposureLayerId) {
      setError(t("errors.pickExposureLayer"));
      return;
    }

    const exposureLayer = project.readResult.layers.find((layer) => layer.id === exposureLayerId);
    if (!exposureLayer || !isExposableLayer(exposureLayer)) {
      setError(t("errors.invalidExposureLayer"));
      return;
    }

    const requestId = generateRequestRef.current + 1;
    generateRequestRef.current = requestId;
    setGeneratingExposure(true);
    setExposureStatus(t("exposure.generatingPath"));
    setExposureFlash(null);
    setError(null);

    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });

    if (generateRequestRef.current !== requestId) {
      return;
    }

    try {
      const sourceUnits = detectSourceUnits(
        project.plotResult,
        project.readResult,
        project.viewBox,
      );
      const plan = planExposureFromLayer(
        project.plotResult,
        project.renderLayersResult,
        exposureLayerId,
        project.viewBox,
        sourceUnits,
        settings,
        project.readResult.layers,
        project.readResult,
        viewMode === "bottom",
      );
      if (generateRequestRef.current !== requestId) {
        return;
      }

      setJob(plan.job);
      setEngraveLineCount(plan.engraveLineCount);
      setChainCount(plan.job.chainCount);
      setRingCount(plan.debug.ringCount);
      setDisplayChains(plan.displayChains);
      setShowHatch(true);
      setSimOpen(false);
      setSimPlaying(false);
      setSimProgress(0);
      lastGeneratedFingerprintRef.current = `${exposureGeometryFingerprint(exposureLayerId, settings)}|${viewMode}`;
      setExposureStatus(null);
    } catch (err) {
      if (generateRequestRef.current !== requestId) {
        return;
      }
      setJob(null);
      setEngraveLineCount(0);
      setChainCount(0);
      setRingCount(0);
      setDisplayChains([]);
      setShowHatch(false);
      setSimOpen(false);
      setSimPlaying(false);
      setSimProgress(0);
      setExposureStatus(null);
      setExposureFlash(null);
      lastGeneratedFingerprintRef.current = null;
      setError(
        err instanceof Error ? translateError(err.message, t) : t("errors.generateGcode"),
      );
    } finally {
      if (generateRequestRef.current === requestId) {
        setGeneratingExposure(false);
      }
    }
  }, [project, exposureLayerId, settings, viewMode, t]);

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
    setShowHatch(false);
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

  useEffect(() => {
    if (!project || !exposureLayerId || !lastGeneratedFingerprintRef.current) {
      return;
    }
    if (exposureGeometryKey === lastGeneratedFingerprintRef.current) {
      return;
    }

    const timer = window.setTimeout(() => {
      void handleGenerate();
    }, 450);

    return () => window.clearTimeout(timer);
  }, [project, exposureLayerId, exposureGeometryKey, handleGenerate]);

  const exposureLayerMismatch = useMemo(() => {
    if (!project) {
      return false;
    }
    return !exposureLayerMatchesView(
      project.readResult.layers,
      exposureLayerId,
      viewMode,
    );
  }, [project, exposureLayerId, viewMode]);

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

    if (isExposableLayer(layer)) {
      setExposureLayerId(layerId);
    }
  }

  function handleExposureLayerChange(layerId: string) {
    setExposureLayerId(layerId);
    const layer = project?.readResult.layers.find((item) => item.id === layerId);
    const nextView = layer ? viewModeForLayerSide(layer) : null;
    if (nextView) {
      setViewMode(nextView);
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
      setExposureFlash(t("project.saved"));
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
    setExposureLayerId(null);
    setSettings(DEFAULT_SETTINGS);
    setJob(null);
    setEngraveLineCount(0);
    setChainCount(0);
    setRingCount(0);
    setDisplayChains([]);
    setShowHatch(false);
    setSimOpen(false);
    setSimPlaying(false);
    setSimProgress(0);
    setShowGcodeMinimap(false);
    setExposureStatus(null);
    setExposureFlash(null);
    setViewMode("top");
    setDisplayUnit("mm");
    setGridStep(defaultGridStep("mm"));
    setFlipHorizontal(false);
    setViewerTool("pan");
    setError(null);
    lastGeneratedFingerprintRef.current = null;
    void clearAutosave().finally(() => {
      skipPersistRef.current = false;
    });
  }

  async function handleDownload() {
    if (!job) {
      return;
    }

    const exposureLayer = project?.readResult.layers.find((layer) => layer.id === exposureLayerId);
    const filename = exposureLayer ? gcodeFilenameForLayer(exposureLayer) : "exposure.nc";

    try {
      await downloadText(filename, job.gcode);
      setExposureFlash(t("exposure.downloadSaved", { filename }));
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? translateError(err.message, t) : t("errors.downloadGcode"),
      );
    }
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

  const handleMachineStatusChange = useCallback((snapshot: MachineStatusSnapshot) => {
    setMachineStatus(snapshot);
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
          <ResizablePanel side="left" title={t("panels.layers")} defaultWidth={300}>
            <LayerPanel
              layers={project.readResult.layers}
              visibleLayerIds={visibleLayerIds}
              selectedLayerId={selectedLayerId}
              exposureLayerId={exposureLayerId}
              layerOpacities={layerOpacities}
              onToggleVisibility={toggleLayerVisibility}
              onShowAll={showAllLayers}
              onHideAll={hideAllLayers}
              onSelectLayer={selectLayer}
              onOpacityChange={setLayerOpacity}
            />
          </ResizablePanel>

          <section className="center-stage">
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
              camSimActive={viewerSimActive}
              camSimPlaying={viewerSimPlaying}
              camSimProgress={viewerSimProgress}
              camSimSpeed={simSpeed}
              camSimFeedRate={settings.feedRate}
              camSimLengthMm={engraveLengthMm}
              camSimUiRef={camSimUiRef}
              gcodeSimMapRef={gcodeSimMapRef}
              onCamSimComplete={handleCamSimComplete}
              camSpotDiameterSource={camSpotDiameterSource}
              headMarkerSource={machineOverlay.head}
              workAreaSource={machineOverlay.area}
              workZeroSource={machineOverlay.zero}
              camSimShowHead={!liveRunActive}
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
                  feedRate={settings.feedRate}
                  disabled={exposurePreviewStale || generatingExposure}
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
          </section>

          <ResizablePanel side="right" title={t("panels.properties")} defaultWidth={340}>
            <RightDock
              tabs={[
                {
                  id: "exposure",
                  label: t("exposure.title"),
                  content: (
                    <ExposurePanel
                      settings={settings}
                      job={job}
                      engraveLineCount={engraveLineCount}
                      chainCount={chainCount}
                      ringCount={ringCount}
                      effectivePitchMm={
                        settings.autoPitch
                          ? settings.spotDiameterMm * (1 - settings.overlapRatio)
                          : settings.linePitch
                      }
                      exposureLayers={exposableLayers(project.readResult.layers)}
                      exposureLayerId={exposureLayerId}
                      onExposureLayerChange={handleExposureLayerChange}
                      onChange={(partial) => setSettings((prev) => ({ ...prev, ...partial }))}
                      onGenerate={handleGenerate}
                      onDownload={handleDownload}
                      onShowHatch={() => setShowHatch((prev) => !prev)}
                      onStartSim={handleStartSim}
                      showHatch={showHatch}
                      simOpen={simOpen}
                      exposureLayerMismatch={exposureLayerMismatch}
                      previewStale={exposurePreviewStale}
                      generating={generatingExposure}
                      flashMessage={exposureFlash}
                      disabled={!project}
                    />
                  ),
                },
                {
                  id: "machine",
                  label: t("machine.title"),
                  content: (
                    <MachinePanel job={job} onStatusChange={handleMachineStatusChange} />
                  ),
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
            : generatingExposure || exposurePreviewStale
              ? (exposureStatus ?? t("exposure.generatingGcode"))
              : project
                ? t("common.ready")
                : t("status.dropHint")
        }
      />
    </main>
  );
}

export default App;

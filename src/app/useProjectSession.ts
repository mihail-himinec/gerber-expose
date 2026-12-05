import { useCallback, useEffect, useRef, useState } from "react";

import { isTauri } from "@tauri-apps/api/core";
import type { LoadingPhase } from "../components/LoadingSplash";
import type {
  OperationInitialState,
  OperationPreviewSnapshot,
} from "../components/OperationWorkspace";
import { translateError, useI18n } from "../i18n";
import { DEFAULT_EXPOSURE_SETTINGS } from "../lib/cam/defaultSettings";
import { inferInitialViewMode } from "../lib/gerber/exposureLayer";
import { loadGerberFiles } from "../lib/gerber/loadGerber";
import { fetchSampleFiles } from "../lib/gerber/loadSamples";
import type { GerberProject } from "../lib/gerber/types";
import type { OperationKind } from "../lib/machine";
import { clearAutosave, loadAutosave, saveAutosave } from "../lib/project/autosave";
import { readProjectFileFromDisk, saveProjectFile } from "../lib/project/projectFile";
import {
  getRecentSnapshot,
  listRecentProjects,
  projectSourceKey,
  removeRecentProject,
  upsertRecentProject,
  type RecentProjectMeta,
} from "../lib/project/recentProjects";
import { restoredSessionFromProject, augmentRestoredSessionWithCamPreview } from "../lib/project/restore";
import {
  buildProjectSnapshot,
  filesFromProjectSource,
  parseProjectFile,
  readFilesAsSource,
} from "../lib/project/serialize";
import type {
  LaserProjectV1,
  OperationSessionState,
  ProjectSource,
  RestoredSessionUi,
} from "../lib/project/types";
import type { WorkspaceMode } from "../lib/ui/panelPrefs";
import { defaultGridStep } from "../lib/viewer/units";
import { renderProjectThumbnail } from "../lib/viewer/thumbnail";
import { coerceViewerTool } from "./appHelpers";
import type { LayerViewState } from "./useLayerViewState";

export type ProjectSessionDeps = {
  project: GerberProject | null;
  setProject: (project: GerberProject | null) => void;
  projectSource: ProjectSource | null;
  setProjectSource: (source: ProjectSource | null) => void;
  projectDisplayName: (source: ProjectSource) => string;
  activeOp: OperationKind;
  setActiveOp: (op: OperationKind) => void;
  previews: Record<OperationKind, OperationPreviewSnapshot | null>;
  setPreviews: (previews: Record<OperationKind, OperationPreviewSnapshot | null>) => void;
  layerView: LayerViewState;
  setWorkspaceMode: (mode: WorkspaceMode) => void;
  setError: (message: string | null) => void;
  setFlashMessage: (message: string | null) => void;
  resetSimUi: () => void;
};

export function useProjectSession({
  project,
  setProject,
  projectSource,
  setProjectSource,
  projectDisplayName,
  activeOp,
  setActiveOp,
  previews,
  setPreviews,
  layerView,
  setWorkspaceMode,
  setError,
  setFlashMessage,
  resetSimUi,
}: ProjectSessionDeps) {
  const { t } = useI18n();
  const {
    viewMode,
    setViewMode,
    visibleLayerIds,
    setVisibleLayerIds,
    selectedLayerId,
    setSelectedLayerId,
    layerOpacities,
    setLayerOpacities,
    layerColors,
    setLayerColors,
    displayUnit,
    setDisplayUnit,
    gridStep,
    setGridStep,
    gridStyle,
    setGridStyle,
    flipHorizontal,
    setFlipHorizontal,
    viewerTool,
    setViewerTool,
  } = layerView;

  const fileInputRef = useRef<HTMLInputElement>(null);
  const projectInputRef = useRef<HTMLInputElement>(null);
  const skipPersistRef = useRef(true);
  const [recentProjects, setRecentProjects] = useState<RecentProjectMeta[]>([]);
  const recentThumbRef = useRef<{ id: string; data: string } | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);
  const [loading, setLoading] = useState(false);
  const [loadingPhase, setLoadingPhase] = useState<LoadingPhase>("preparing");
  const [loadingFileCount, setLoadingFileCount] = useState<number | undefined>();
  const [loadingSample, setLoadingSample] = useState(false);

  const [initialOps, setInitialOps] = useState<Record<OperationKind, OperationInitialState | undefined>>(
    { exposure: undefined, mill: undefined },
  );
  const [workspaceEpoch, setWorkspaceEpoch] = useState(0);

  const refreshRecents = useCallback(async () => {
    try {
      setRecentProjects(await listRecentProjects());
    } catch {
      // Ignore an unreadable recents store.
    }
  }, []);

  const resetSharedSession = useCallback(() => {
    setPreviews({ exposure: null, mill: null });
    resetSimUi();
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

  return {
    fileInputRef,
    projectInputRef,
    recentProjects,
    bootstrapping,
    loading,
    loadingPhase,
    loadingFileCount,
    loadingSample,
    initialOps,
    workspaceEpoch,
    loadFiles,
    loadSample,
    handleSaveProject,
    handleOpenProject,
    handleProjectFileInput,
    handleOpenRecent,
    handleRemoveRecent,
    handleNewProject,
  };
}

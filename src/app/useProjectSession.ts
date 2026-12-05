import { useCallback, useEffect, useRef } from "react";

import { isTauri } from "@tauri-apps/api/core";
import { useShallow } from "zustand/react/shallow";
import { translateError, useI18n } from "../i18n";
import { DEFAULT_EXPOSURE_SETTINGS } from "../lib/cam/defaultSettings";
import { loadGerberFiles } from "../lib/gerber/loadGerber";
import { fetchSampleFiles } from "../lib/gerber/loadSamples";
import type { OperationKind } from "../lib/machine";
import { clearAutosave, loadAutosave, saveAutosave } from "../lib/project/autosave";
import { readProjectFileFromDisk, saveProjectFile } from "../lib/project/projectFile";
import {
  getRecentSnapshot,
  listRecentProjects,
  projectSourceKey,
  removeRecentProject,
  upsertRecentProject,
} from "../lib/project/recentProjects";
import { restoredSessionFromProject, augmentRestoredSessionWithCamPreview } from "../lib/project/restore";
import {
  buildProjectSnapshot,
  filesFromProjectSource,
  parseProjectFile,
  readFilesAsSource,
} from "../lib/project/serialize";
import type { LaserProjectV1, OperationSessionState, ProjectSource } from "../lib/project/types";
import { renderProjectThumbnail } from "../lib/viewer/thumbnail";
import { appStore, useAppStore } from "./store";

export type ProjectSessionDeps = {
  projectDisplayName: (source: ProjectSource) => string;
};

export function useProjectSession({ projectDisplayName }: ProjectSessionDeps) {
  const { t } = useI18n();
  const {
    project,
    projectSource,
    recentProjects,
    bootstrapping,
    loading,
    loadingPhase,
    loadingFileCount,
    loadingSample,
    activeOp,
    previews,
    initialOps,
    workspaceEpoch,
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
  } = useAppStore(
    useShallow((s) => ({
      project: s.project,
      projectSource: s.projectSource,
      recentProjects: s.recentProjects,
      bootstrapping: s.bootstrapping,
      loading: s.loading,
      loadingPhase: s.loadingPhase,
      loadingFileCount: s.loadingFileCount,
      loadingSample: s.loadingSample,
      activeOp: s.activeOp,
      previews: s.previews,
      initialOps: s.initialOps,
      workspaceEpoch: s.workspaceEpoch,
      viewMode: s.viewMode,
      visibleLayerIds: s.visibleLayerIds,
      selectedLayerId: s.selectedLayerId,
      layerOpacities: s.layerOpacities,
      layerColors: s.layerColors,
      displayUnit: s.displayUnit,
      gridStep: s.gridStep,
      gridStyle: s.gridStyle,
      flipHorizontal: s.flipHorizontal,
      viewerTool: s.viewerTool,
    })),
  );
  const {
    setProjectSource,
    setRecentProjects,
    setBootstrapping,
    setLoadingPhase,
    setLoadingFileCount,
    endLoading,
    applyLoadedProject,
    applyRestoredSession,
    resetProject,
    setError,
    setFlashMessage,
  } = appStore.getState();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const projectInputRef = useRef<HTMLInputElement>(null);
  const skipPersistRef = useRef(true);
  const recentThumbRef = useRef<{ id: string; data: string } | null>(null);

  const refreshRecents = useCallback(async () => {
    try {
      setRecentProjects(await listRecentProjects());
    } catch {
      // Ignore an unreadable recents store.
    }
  }, []);

  const beginLoading = useCallback(async (options: { sample: boolean; fileCount?: number }) => {
    appStore.getState().beginLoading(options);
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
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
    [beginLoading, t],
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
    [beginLoading, t],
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
    [beginLoading, t],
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
    resetProject();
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

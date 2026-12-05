import type { LoadingPhase } from "../../components/LoadingSplash";
import { inferInitialViewMode } from "../../lib/gerber/exposureLayer";
import type { GerberProject } from "../../lib/gerber/types";
import type { RecentProjectMeta } from "../../lib/project/recentProjects";
import type { ProjectSource, RestoredSessionUi } from "../../lib/project/types";
import { defaultGridStep } from "../../lib/viewer/units";
import { coerceViewerTool } from "../appHelpers";
import { emptyInitialOps, emptyPreviews } from "./operationSlice";
import type { AppSliceCreator, AppState } from "./types";

export type ProjectSlice = {
  project: GerberProject | null;
  projectSource: ProjectSource | null;
  recentProjects: RecentProjectMeta[];
  /** True until the autosave restore attempt on startup has finished. */
  bootstrapping: boolean;
  loading: boolean;
  loadingPhase: LoadingPhase;
  loadingFileCount: number | undefined;
  loadingSample: boolean;

  setProjectSource: (source: ProjectSource | null) => void;
  setRecentProjects: (recents: RecentProjectMeta[]) => void;
  setBootstrapping: (bootstrapping: boolean) => void;
  setLoadingPhase: (phase: LoadingPhase) => void;
  setLoadingFileCount: (count: number | undefined) => void;
  beginLoading: (options: { sample: boolean; fileCount?: number }) => void;
  endLoading: () => void;
  /** Fresh Gerber load: default layer/view state for the new board. */
  applyLoadedProject: (loaded: GerberProject) => void;
  /** Project file / autosave / recent restore: layer, view and per-op state from the session. */
  applyRestoredSession: (
    loaded: GerberProject,
    session: RestoredSessionUi,
    source: ProjectSource,
  ) => void;
  /** Back to the start screen with default view settings. */
  resetProject: () => void;
};

/** Cleared whenever a different project (or none) becomes current. */
function sharedSessionReset(): Partial<AppState> {
  return {
    previews: emptyPreviews(),
    simOpen: false,
    simPlaying: false,
    simProgress: 0,
    showGcodeMinimap: false,
    flashMessage: null,
    toasts: [],
  };
}

export const createProjectSlice: AppSliceCreator<ProjectSlice> = (set, get) => ({
  project: null,
  projectSource: null,
  recentProjects: [],
  bootstrapping: true,
  loading: false,
  loadingPhase: "preparing",
  loadingFileCount: undefined,
  loadingSample: false,

  setProjectSource: (projectSource) => set({ projectSource }),
  setRecentProjects: (recentProjects) => set({ recentProjects }),
  setBootstrapping: (bootstrapping) => set({ bootstrapping }),
  setLoadingPhase: (loadingPhase) => set({ loadingPhase }),
  setLoadingFileCount: (loadingFileCount) => set({ loadingFileCount }),

  beginLoading: ({ sample, fileCount }) =>
    set({
      loading: true,
      loadingSample: sample,
      loadingFileCount: fileCount,
      loadingPhase: "preparing",
      error: null,
    }),

  endLoading: () => set({ loading: false, loadingFileCount: undefined, loadingSample: false }),

  applyLoadedProject: (loaded) => {
    const layers = loaded.readResult.layers;
    set((state) => ({
      project: loaded,
      visibleLayerIds: new Set(layers.map((layer) => layer.id)),
      selectedLayerId: layers[0]?.id ?? null,
      layerOpacities: {},
      layerColors: {},
      viewMode: inferInitialViewMode(layers, layers[0]?.id),
      activeOp: "exposure",
      initialOps: emptyInitialOps(),
      workspaceEpoch: state.workspaceEpoch + 1,
      ...sharedSessionReset(),
    }));
  },

  applyRestoredSession: (loaded, session, source) =>
    set((state) => ({
      project: loaded,
      projectSource: source,
      visibleLayerIds: session.visibleLayerIds,
      selectedLayerId: session.selectedLayerId,
      layerOpacities: session.layerOpacities,
      layerColors: session.layerColors,
      viewMode: session.viewMode,
      displayUnit: session.displayUnit,
      gridStep: session.gridStep,
      gridStyle: session.gridStyle,
      flipHorizontal: session.flipHorizontal,
      viewerTool: coerceViewerTool(session.viewerTool),
      activeOp: session.activeOperation,
      initialOps: {
        exposure: session.operations.exposure,
        mill: session.operations.mill,
      },
      workspaceEpoch: state.workspaceEpoch + 1,
      ...sharedSessionReset(),
    })),

  resetProject: () => {
    get().setWorkspaceMode("path");
    set((state) => ({
      project: null,
      projectSource: null,
      visibleLayerIds: new Set(),
      selectedLayerId: null,
      layerOpacities: {},
      layerColors: {},
      activeOp: "exposure",
      initialOps: emptyInitialOps(),
      workspaceEpoch: state.workspaceEpoch + 1,
      ...sharedSessionReset(),
      viewMode: "top",
      displayUnit: "mm",
      gridStep: defaultGridStep("mm"),
      flipHorizontal: false,
      viewerTool: "pan",
      error: null,
    }));
  },
});

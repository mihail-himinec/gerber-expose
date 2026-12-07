import {
  getPanelPref,
  setPanelPref,
  type PanelPrefs,
  type WorkspaceMode,
} from "../../lib/ui/panelPrefs";
import {
  applyTheme,
  readStoredTheme,
  writeStoredTheme,
  type ThemeId,
} from "../../lib/ui/themes";
import { resolveUpdater, type AppSliceCreator, type AppState, type Updater } from "./types";

export type ToastTone = "info" | "success" | "warning" | "error";

export type AppToast = {
  id: number;
  message: string;
  tone: ToastTone;
};

const TOAST_LIMIT = 4;
const TOAST_MS: Record<ToastTone, number> = {
  info: 4000,
  success: 4500,
  warning: 7000,
  error: 8000,
};

let nextToastId = 1;

function appendToast(toasts: AppToast[], message: string, tone: ToastTone): AppToast[] {
  const toast: AppToast = { id: nextToastId, message, tone };
  nextToastId += 1;
  return [...toasts.slice(-(TOAST_LIMIT - 1)), toast];
}

export type UiSlice = {
  /** Mirrored to `panelPrefs` (localStorage) on every change. */
  workspaceMode: WorkspaceMode;
  leftPanelCollapsed: boolean;
  rightPanelCollapsed: boolean;
  terminalCollapsed: boolean;
  terminalHeight: number;
  appSettingsOpen: boolean;
  /** IDE-style UI color preset (`data-theme` on `<html>`). */
  uiTheme: ThemeId;
  /** Last error string (call sites); UI shows via `toasts`. */
  error: string | null;
  /** Last flash string (call sites); UI shows via `toasts`. */
  flashMessage: string | null;
  toasts: AppToast[];

  simOpen: boolean;
  simPlaying: boolean;
  simProgress: number;
  simSpeed: number;
  showGcodeMinimap: boolean;

  setWorkspaceMode: (mode: Updater<WorkspaceMode>) => void;
  setLeftPanelCollapsed: (collapsed: Updater<boolean>) => void;
  setRightPanelCollapsed: (collapsed: Updater<boolean>) => void;
  setTerminalCollapsed: (collapsed: Updater<boolean>) => void;
  setTerminalHeight: (height: number) => void;
  setAppSettingsOpen: (open: boolean) => void;
  setUiTheme: (theme: ThemeId) => void;
  setError: (message: string | null) => void;
  setFlashMessage: (message: string | null) => void;
  pushToast: (message: string, tone?: ToastTone) => void;
  dismissToast: (id: number) => void;

  setSimPlaying: (playing: Updater<boolean>) => void;
  setSimProgress: (progress: number) => void;
  setSimSpeed: (speed: number) => void;
  setShowGcodeMinimap: (show: Updater<boolean>) => void;
  /** Open the CAM simulation and start playing from the beginning. */
  openSim: () => void;
  resetSimUi: () => void;
};

type PanelPrefKey = keyof PanelPrefs & keyof UiSlice;

export const createUiSlice: AppSliceCreator<UiSlice> = (set, get) => {
  const setPanel =
    <K extends PanelPrefKey>(key: K) =>
    (next: Updater<PanelPrefs[K]>) => {
      const value = resolveUpdater(next, getPanelPref(key));
      setPanelPref(key, value);
      set({ [key]: value } as Partial<AppState>);
    };

  const pushToast = (message: string, tone: ToastTone = "info") => {
    const trimmed = message.trim();
    if (!trimmed) {
      return;
    }
    const id = nextToastId;
    set((state) => ({ toasts: appendToast(state.toasts, trimmed, tone) }));
    window.setTimeout(() => {
      get().dismissToast(id);
    }, TOAST_MS[tone]);
  };

  return {
    workspaceMode: getPanelPref("workspaceMode"),
    leftPanelCollapsed: getPanelPref("leftPanelCollapsed"),
    rightPanelCollapsed: getPanelPref("rightPanelCollapsed"),
    terminalCollapsed: getPanelPref("terminalCollapsed"),
    terminalHeight: 200,
    appSettingsOpen: false,
    uiTheme: readStoredTheme(),
    error: null,
    flashMessage: null,
    toasts: [],

    simOpen: false,
    simPlaying: false,
    simProgress: 0,
    simSpeed: 10,
    showGcodeMinimap: false,

    setWorkspaceMode: setPanel("workspaceMode"),
    setLeftPanelCollapsed: setPanel("leftPanelCollapsed"),
    setRightPanelCollapsed: setPanel("rightPanelCollapsed"),
    setTerminalCollapsed: setPanel("terminalCollapsed"),
    setTerminalHeight: (terminalHeight) => set({ terminalHeight }),
    setAppSettingsOpen: (appSettingsOpen) => set({ appSettingsOpen }),
    setUiTheme: (theme) => {
      writeStoredTheme(theme);
      applyTheme(theme);
      set({ uiTheme: theme });
    },
    setError: (message) => {
      if (message) {
        set({ error: message });
        pushToast(message, "error");
      } else {
        set({ error: null });
      }
    },
    setFlashMessage: (message) => {
      if (message) {
        set({ flashMessage: message });
        pushToast(message, "success");
      } else {
        set({ flashMessage: null });
      }
    },
    pushToast,
    dismissToast: (id) =>
      set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),

    setSimPlaying: (next) => set((state) => ({ simPlaying: resolveUpdater(next, state.simPlaying) })),
    setSimProgress: (simProgress) => set({ simProgress }),
    setSimSpeed: (simSpeed) => set({ simSpeed }),
    setShowGcodeMinimap: (next) =>
      set((state) => ({ showGcodeMinimap: resolveUpdater(next, state.showGcodeMinimap) })),
    openSim: () => set({ simOpen: true, simProgress: 0, simPlaying: true }),
    resetSimUi: () =>
      set({ simOpen: false, simPlaying: false, simProgress: 0, showGcodeMinimap: false }),
  };
};

import { useCallback, useSyncExternalStore } from "react";

const STORAGE_KEY = "gerber-expose.panel-prefs";

/** Workspace modes around a shared board viewer (replaces prepare/machine tabs). */
export type WorkspaceMode = "board" | "path" | "run";

/** Board stage render path: Canvas2D stack vs Three.js scene. */
export type ViewerSceneMode = "2d" | "3d";

export type PanelPrefs = {
  layersOpen: boolean;
  camToolOpen: boolean;
  camOutputOpen: boolean;
  leftPanelCollapsed: boolean;
  rightPanelCollapsed: boolean;
  terminalCollapsed: boolean;
  workspaceMode: WorkspaceMode;
  viewerSceneMode: ViewerSceneMode;
  /** 3D layer explode amount: 0 = assembled, 1 = fully spread. */
  viewerExplode: number;
};

const DEFAULTS: PanelPrefs = {
  layersOpen: true,
  camToolOpen: true,
  camOutputOpen: false,
  leftPanelCollapsed: false,
  rightPanelCollapsed: false,
  terminalCollapsed: true,
  workspaceMode: "path",
  viewerSceneMode: "2d",
  viewerExplode: 0,
};

function coerceWorkspaceMode(value: unknown): WorkspaceMode {
  if (value === "board" || value === "path" || value === "run") {
    return value;
  }
  // Migrate legacy prepare/machine tab prefs.
  if (value === "machine") {
    return "run";
  }
  if (value === "prepare") {
    return "path";
  }
  return DEFAULTS.workspaceMode;
}

function coerceViewerSceneMode(value: unknown): ViewerSceneMode {
  return value === "3d" || value === "2d" ? value : DEFAULTS.viewerSceneMode;
}

function coerceViewerExplode(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULTS.viewerExplode;
  }
  return Math.max(0, Math.min(1, value));
}

let prefs: PanelPrefs = readStored();
const listeners = new Set<() => void>();

function readStored(): PanelPrefs {
  if (typeof localStorage === "undefined") {
    return { ...DEFAULTS };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULTS };
    }
    const parsed = JSON.parse(raw) as Partial<PanelPrefs> & { appTab?: unknown };
    return {
      layersOpen: typeof parsed.layersOpen === "boolean" ? parsed.layersOpen : DEFAULTS.layersOpen,
      camToolOpen: typeof parsed.camToolOpen === "boolean" ? parsed.camToolOpen : DEFAULTS.camToolOpen,
      camOutputOpen:
        typeof parsed.camOutputOpen === "boolean" ? parsed.camOutputOpen : DEFAULTS.camOutputOpen,
      leftPanelCollapsed:
        typeof parsed.leftPanelCollapsed === "boolean"
          ? parsed.leftPanelCollapsed
          : DEFAULTS.leftPanelCollapsed,
      rightPanelCollapsed:
        typeof parsed.rightPanelCollapsed === "boolean"
          ? parsed.rightPanelCollapsed
          : DEFAULTS.rightPanelCollapsed,
      terminalCollapsed:
        typeof parsed.terminalCollapsed === "boolean"
          ? parsed.terminalCollapsed
          : DEFAULTS.terminalCollapsed,
      workspaceMode: coerceWorkspaceMode(parsed.workspaceMode ?? parsed.appTab),
      viewerSceneMode: coerceViewerSceneMode(parsed.viewerSceneMode),
      viewerExplode: coerceViewerExplode(parsed.viewerExplode),
    };
  } catch {
    return { ...DEFAULTS };
  }
}

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function persist(next: PanelPrefs) {
  prefs = next;
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPanelPref<K extends keyof PanelPrefs>(key: K): PanelPrefs[K] {
  return prefs[key];
}

export function setPanelPref<K extends keyof PanelPrefs>(key: K, value: PanelPrefs[K]) {
  if (value === prefs[key]) {
    return;
  }
  persist({ ...prefs, [key]: value });
}

export function usePanelPref<K extends keyof PanelPrefs>(
  key: K,
): [PanelPrefs[K], (value: PanelPrefs[K] | ((prev: PanelPrefs[K]) => PanelPrefs[K])) => void] {
  const value = useSyncExternalStore(
    subscribe,
    () => prefs[key],
    () => DEFAULTS[key],
  );

  const setValue = useCallback(
    (next: PanelPrefs[K] | ((prev: PanelPrefs[K]) => PanelPrefs[K])) => {
      setPanelPref(key, typeof next === "function" ? next(prefs[key]) : next);
    },
    [key],
  );

  return [value, setValue];
}

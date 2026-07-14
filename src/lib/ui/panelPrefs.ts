import { useCallback, useSyncExternalStore } from "react";

const STORAGE_KEY = "gerber-expose.panel-prefs";

export type AppTabPref = "prepare" | "machine";

export type PanelPrefs = {
  layersOpen: boolean;
  camToolOpen: boolean;
  camOutputOpen: boolean;
  leftPanelCollapsed: boolean;
  rightPanelCollapsed: boolean;
  terminalCollapsed: boolean;
  appTab: AppTabPref;
};

const DEFAULTS: PanelPrefs = {
  layersOpen: true,
  camToolOpen: true,
  camOutputOpen: false,
  leftPanelCollapsed: false,
  rightPanelCollapsed: false,
  terminalCollapsed: true,
  appTab: "prepare",
};

function coerceAppTab(value: unknown): AppTabPref {
  return value === "machine" ? "machine" : "prepare";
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
    const parsed = JSON.parse(raw) as Partial<PanelPrefs>;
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
      appTab: coerceAppTab(parsed.appTab),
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
      const resolved = typeof next === "function" ? next(prefs[key]) : next;
      if (resolved === prefs[key]) {
        return;
      }
      persist({ ...prefs, [key]: resolved });
    },
    [key],
  );

  return [value, setValue];
}

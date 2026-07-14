const STORAGE_KEY = "gerber-expose.app-settings";

export interface AppSettings {
  /**
   * Absolute folder for app G-code storage.
   * `null` = platform default (IndexedDB in browser, app local data on Tauri).
   */
  gcodeStoragePath: string | null;
}

const DEFAULTS: AppSettings = {
  gcodeStoragePath: null,
};

type Listener = () => void;
const listeners = new Set<Listener>();

function readStored(): AppSettings {
  if (typeof localStorage === "undefined") {
    return { ...DEFAULTS };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULTS };
    }
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      gcodeStoragePath:
        typeof parsed.gcodeStoragePath === "string" && parsed.gcodeStoragePath.trim()
          ? parsed.gcodeStoragePath.trim()
          : null,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

let settings: AppSettings = readStored();

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

export function getAppSettings(): AppSettings {
  return settings;
}

export function setAppSettings(partial: Partial<AppSettings>): AppSettings {
  settings = {
    gcodeStoragePath:
      partial.gcodeStoragePath === undefined
        ? settings.gcodeStoragePath
        : partial.gcodeStoragePath && partial.gcodeStoragePath.trim()
          ? partial.gcodeStoragePath.trim()
          : null,
  };
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  }
  emit();
  return settings;
}

export function subscribeAppSettings(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** IDE-style UI color theme presets (CSS `data-theme` on `<html>`). */

export const THEME_FAMILY_IDS = [
  "forest",
  "slate",
  "ocean",
  "amber",
  "sand",
  "nord",
  "rose",
  "graphite",
  "contrast",
] as const;

export type ThemeFamilyId = (typeof THEME_FAMILY_IDS)[number];

export const THEME_MODES = ["dark", "light"] as const;

export type ThemeMode = (typeof THEME_MODES)[number];

export type ThemeId = `${ThemeFamilyId}-${ThemeMode}`;

export const DEFAULT_THEME_ID: ThemeId = "forest-dark";

export type ThemeSwatches = [string, string, string, string];

export type ThemeFamilyMeta = {
  id: ThemeFamilyId;
  /** i18n key under `appSettings.themes.*` */
  labelKey: ThemeFamilyId;
  swatches: Record<ThemeMode, ThemeSwatches>;
};

export const THEME_FAMILIES: readonly ThemeFamilyMeta[] = [
  {
    id: "forest",
    labelKey: "forest",
    swatches: {
      dark: ["#0c0d0c", "#151715", "#2f9e64", "#ff6b7d"],
      light: ["#eef1ee", "#ffffff", "#1d7a4c", "#e11d48"],
    },
  },
  {
    id: "slate",
    labelKey: "slate",
    swatches: {
      dark: ["#0e1116", "#161b22", "#38bdf8", "#fb7185"],
      light: ["#eef2f7", "#ffffff", "#0284c7", "#e11d48"],
    },
  },
  {
    id: "ocean",
    labelKey: "ocean",
    swatches: {
      dark: ["#0a1218", "#12202b", "#2dd4bf", "#f472b6"],
      light: ["#e8f4f2", "#ffffff", "#0d9488", "#db2777"],
    },
  },
  {
    id: "amber",
    labelKey: "amber",
    swatches: {
      dark: ["#12100e", "#1c1814", "#f59e0b", "#fb7185"],
      light: ["#f7f1e8", "#fffdf8", "#d97706", "#e11d48"],
    },
  },
  {
    id: "sand",
    labelKey: "sand",
    swatches: {
      dark: ["#1a1714", "#24201c", "#d4a574", "#e8a0a8"],
      light: ["#f6f1ea", "#fcf9f4", "#c4a484", "#d4848c"],
    },
  },
  {
    id: "nord",
    labelKey: "nord",
    swatches: {
      dark: ["#2e3440", "#3b4252", "#88c0d0", "#bf616a"],
      light: ["#eceff4", "#ffffff", "#5e81ac", "#bf616a"],
    },
  },
  {
    id: "rose",
    labelKey: "rose",
    swatches: {
      dark: ["#140f12", "#1e161b", "#f43f5e", "#fb7185"],
      light: ["#faf4f6", "#ffffff", "#e11d48", "#be123c"],
    },
  },
  {
    id: "graphite",
    labelKey: "graphite",
    swatches: {
      dark: ["#111113", "#19191c", "#60a5fa", "#f87171"],
      light: ["#f2f2f4", "#ffffff", "#2563eb", "#dc2626"],
    },
  },
  {
    id: "contrast",
    labelKey: "contrast",
    swatches: {
      dark: ["#000000", "#0a0a0a", "#a3e635", "#ff0040"],
      light: ["#ffffff", "#f5f5f5", "#65a30d", "#ff0040"],
    },
  },
] as const;

/** @deprecated Prefer THEME_FAMILIES — kept for any flat consumers. */
export const THEME_IDS: readonly ThemeId[] = THEME_FAMILY_IDS.flatMap((family) =>
  THEME_MODES.map((mode) => `${family}-${mode}` as ThemeId),
);

const STORAGE_KEY = "gerber-expose.ui-theme";

/** Map pre-family theme ids to the new `{family}-{mode}` scheme. */
const LEGACY_THEME_MAP: Record<string, ThemeId> = {
  forest: "forest-dark",
  slate: "slate-dark",
  ocean: "ocean-dark",
  amber: "amber-dark",
  nord: "nord-dark",
  light: "forest-light",
  contrast: "contrast-dark",
};

export function themeId(family: ThemeFamilyId, mode: ThemeMode): ThemeId {
  return `${family}-${mode}`;
}

export function parseThemeId(value: string): { family: ThemeFamilyId; mode: ThemeMode } | null {
  const dash = value.lastIndexOf("-");
  if (dash <= 0) {
    return null;
  }
  const family = value.slice(0, dash);
  const mode = value.slice(dash + 1);
  if (
    !(THEME_FAMILY_IDS as readonly string[]).includes(family) ||
    !(THEME_MODES as readonly string[]).includes(mode)
  ) {
    return null;
  }
  return { family: family as ThemeFamilyId, mode: mode as ThemeMode };
}

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && parseThemeId(value) !== null;
}

export function resolveThemeId(raw: string | null | undefined): ThemeId {
  if (!raw) {
    return DEFAULT_THEME_ID;
  }
  if (isThemeId(raw)) {
    return raw;
  }
  return LEGACY_THEME_MAP[raw] ?? DEFAULT_THEME_ID;
}

export function readStoredTheme(): ThemeId {
  if (typeof localStorage === "undefined") {
    return DEFAULT_THEME_ID;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const id = resolveThemeId(raw);
    if (raw !== id) {
      writeStoredTheme(id);
    }
    return id;
  } catch {
    return DEFAULT_THEME_ID;
  }
}

export function writeStoredTheme(id: ThemeId): void {
  if (typeof localStorage === "undefined") {
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // ignore quota / private mode
  }
}

/** Apply theme tokens via `data-theme` on `<html>`. */
export function applyTheme(id: ThemeId): void {
  if (typeof document === "undefined") {
    return;
  }
  document.documentElement.dataset.theme = id;
}

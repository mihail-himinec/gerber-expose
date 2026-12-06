import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { isTauri } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";

import { useAppStore } from "../app/store";
import { getAppSettings, setAppSettings } from "../lib/app/settings";
import { getDefaultGcodeStorageDir } from "../lib/gcode/storage";
import {
  parseThemeId,
  THEME_FAMILIES,
  themeId,
  type ThemeFamilyId,
  type ThemeMode,
} from "../lib/ui/themes";
import { useI18n } from "../i18n";

interface AppSettingsModalProps {
  onClose: () => void;
  onStoragePathChange?: () => void;
}

export function AppSettingsModal({ onClose, onStoragePathChange }: AppSettingsModalProps) {
  const { t } = useI18n();
  const tauri = isTauri();
  const uiTheme = useAppStore((s) => s.uiTheme);
  const setUiTheme = useAppStore((s) => s.setUiTheme);
  const [customPath, setCustomPath] = useState(() => getAppSettings().gcodeStoragePath);
  const [resolvedDefault, setResolvedDefault] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsed = parseThemeId(uiTheme);
  const activeFamily = parsed?.family ?? "forest";
  const activeMode: ThemeMode = parsed?.mode ?? "dark";

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!tauri) {
      return;
    }
    let cancelled = false;
    void getDefaultGcodeStorageDir()
      .then((dir) => {
        if (!cancelled) {
          setResolvedDefault(dir);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setResolvedDefault(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [tauri]);

  async function handleBrowse() {
    if (!tauri) {
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        defaultPath: customPath ?? resolvedDefault ?? undefined,
      });
      if (typeof selected === "string" && selected) {
        setCustomPath(selected);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("appSettings.storagePickError"));
    } finally {
      setBusy(false);
    }
  }

  function handleUseDefault() {
    setCustomPath(null);
    setError(null);
  }

  function handleSave() {
    setAppSettings({ gcodeStoragePath: customPath });
    onStoragePathChange?.();
    onClose();
  }

  function selectFamily(family: ThemeFamilyId) {
    setUiTheme(themeId(family, activeMode));
  }

  function selectMode(family: ThemeFamilyId, mode: ThemeMode) {
    setUiTheme(themeId(family, mode));
  }

  const displayPath = customPath ?? resolvedDefault ?? t("appSettings.storageBrowser");

  return createPortal(
    <div className="gcode-modal" role="presentation" onMouseDown={onClose}>
      <div
        className="gcode-modal__panel app-settings-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-settings-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="gcode-modal__header app-settings-modal__header">
          <h2 id="app-settings-title" className="app-settings-modal__title">
            {t("appSettings.title")}
          </h2>
          <div className="gcode-modal__actions">
            <button type="button" className="machine-settings-modal__btn" onClick={onClose}>
              {t("appSettings.cancel")}
            </button>
            <button
              type="button"
              className="machine-settings-modal__btn machine-settings-modal__btn--accent"
              onClick={handleSave}
              disabled={busy}
            >
              {t("appSettings.save")}
            </button>
          </div>
        </header>

        <section className="app-settings-modal__section">
          <h3 className="app-settings-modal__section-title">{t("appSettings.theme")}</h3>
          <div className="app-settings-theme-grid" role="listbox" aria-label={t("appSettings.theme")}>
            {THEME_FAMILIES.map((family) => {
              const active = family.id === activeFamily;
              const swatches = family.swatches[activeMode];
              return (
                <div
                  key={family.id}
                  role="option"
                  aria-selected={active}
                  className={
                    active
                      ? "app-settings-theme-family app-settings-theme-family--active"
                      : "app-settings-theme-family"
                  }
                  onClick={() => selectFamily(family.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      selectFamily(family.id);
                    }
                  }}
                  tabIndex={0}
                >
                  <span className="app-settings-theme-family__chips" aria-hidden="true">
                    {swatches.map((color, index) => (
                      <span
                        key={`${family.id}-${index}`}
                        className="app-settings-theme-family__chip"
                        style={{ background: color }}
                      />
                    ))}
                  </span>
                  <span className="app-settings-theme-family__label">
                    {t(`appSettings.themes.${family.labelKey}`)}
                  </span>
                  <div
                    className="app-settings-theme-family__modes"
                    role="group"
                    aria-label={t(`appSettings.themes.${family.labelKey}`)}
                    onClick={(event) => event.stopPropagation()}
                    onKeyDown={(event) => event.stopPropagation()}
                  >
                    <button
                      type="button"
                      className={
                        active && activeMode === "dark"
                          ? "app-settings-theme-family__mode app-settings-theme-family__mode--active"
                          : "app-settings-theme-family__mode"
                      }
                      onClick={() => selectMode(family.id, "dark")}
                    >
                      {t("appSettings.themeDark")}
                    </button>
                    <button
                      type="button"
                      className={
                        active && activeMode === "light"
                          ? "app-settings-theme-family__mode app-settings-theme-family__mode--active"
                          : "app-settings-theme-family__mode"
                      }
                      onClick={() => selectMode(family.id, "light")}
                    >
                      {t("appSettings.themeLight")}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="app-settings-modal__section">
          <h3 className="app-settings-modal__section-title">{t("appSettings.storageTitle")}</h3>
          <p className="app-settings-modal__hint">{t("appSettings.storageHint")}</p>

          <label className="app-settings-modal__field">
            <span className="app-settings-modal__label">{t("appSettings.storagePath")}</span>
            <input
              className="app-settings-modal__input"
              type="text"
              readOnly
              value={displayPath}
              title={displayPath}
            />
          </label>

          <div className="app-settings-modal__row">
            <button
              type="button"
              className="machine-settings-modal__btn"
              onClick={() => void handleBrowse()}
              disabled={!tauri || busy}
            >
              {t("appSettings.storageBrowse")}
            </button>
            <button
              type="button"
              className="machine-settings-modal__btn machine-settings-modal__btn--ghost"
              onClick={handleUseDefault}
              disabled={busy || customPath === null}
            >
              {t("appSettings.storageUseDefault")}
            </button>
          </div>

          {!tauri ? (
            <p className="app-settings-modal__note">{t("appSettings.storageBrowserOnly")}</p>
          ) : null}
          {customPath ? (
            <p className="app-settings-modal__note">{t("appSettings.storageCustomNote")}</p>
          ) : (
            <p className="app-settings-modal__note">{t("appSettings.storageDefaultNote")}</p>
          )}
          {error ? <p className="machine-settings-modal__error">{error}</p> : null}
        </section>
      </div>
    </div>,
    document.body,
  );
}

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { isTauri } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";

import { getAppSettings, setAppSettings } from "../lib/app/settings";
import { getDefaultGcodeStorageDir } from "../lib/gcode/storage";
import { useI18n } from "../i18n";

interface AppSettingsModalProps {
  onClose: () => void;
  onStoragePathChange?: () => void;
}

export function AppSettingsModal({ onClose, onStoragePathChange }: AppSettingsModalProps) {
  const { t } = useI18n();
  const tauri = isTauri();
  const [customPath, setCustomPath] = useState(() => getAppSettings().gcodeStoragePath);
  const [resolvedDefault, setResolvedDefault] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

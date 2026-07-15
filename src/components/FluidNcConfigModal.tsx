import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { SdCardEntry, SdCardInfo } from "../lib/machine/driver";
import type { MachineDriver } from "../lib/machine";
import { useI18n } from "../i18n";

interface FluidNcConfigModalProps {
  driver: MachineDriver;
  onClose: () => void;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function FluidNcConfigModal({ driver, onClose }: FluidNcConfigModalProps) {
  const { t } = useI18n();

  const [files, setFiles] = useState<SdCardEntry[]>([]);
  const [fsInfo, setFsInfo] = useState<SdCardInfo | null>(null);
  const [activeConfig, setActiveConfig] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [originalContent, setOriginalContent] = useState<string | null>(null);
  const [editContent, setEditContent] = useState<string | null>(null);
  const [fileLoading, setFileLoading] = useState(false);

  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rebootPrompt, setRebootPrompt] = useState(false);
  const [isNewFile, setIsNewFile] = useState(false);

  const canUpload = !!driver.uploadLocalFile;
  const modified = editContent !== null && originalContent !== null && editContent !== originalContent;
  const modifiedRef = useRef(modified);
  modifiedRef.current = modified;

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (modifiedRef.current) {
          if (!window.confirm(t("machine.configSaveConfirm", { name: "…" }))) return;
        }
        onClose();
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, t]);

  const loadFiles = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [info, configName] = await Promise.all([
        driver.listLocalFiles!(),
        driver.getConfigFilename!(),
      ]);
      setFiles(info.files);
      setFsInfo(info);
      setActiveConfig(configName);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [driver]);

  useEffect(() => {
    void loadFiles();
  }, [loadFiles]);

  function confirmDiscardIfModified(): boolean {
    if (!modified) return true;
    return window.confirm(t("machine.configSaveConfirm", { name: selectedFile ?? "" }));
  }

  async function loadFileContent(name: string) {
    if (name === selectedFile) return;
    if (!confirmDiscardIfModified()) return;
    setSelectedFile(name);
    setOriginalContent(null);
    setEditContent(null);
    setFileLoading(true);
    setIsNewFile(false);
    try {
      const content = await driver.showLocalFile!(name);
      setOriginalContent(content);
      setEditContent(content);
    } catch (err) {
      const msg = `Error: ${err instanceof Error ? err.message : String(err)}`;
      setOriginalContent(msg);
      setEditContent(msg);
    } finally {
      setFileLoading(false);
    }
  }

  async function handleSave() {
    if (!selectedFile || editContent === null || saving) return;
    if (!canUpload) return;
    if (!isNewFile && !window.confirm(t("machine.configSaveConfirm", { name: selectedFile }))) return;
    setSaving(true);
    setBusy(true);
    try {
      await driver.uploadLocalFile!(selectedFile, editContent);
      setOriginalContent(editContent);
      setIsNewFile(false);
      await loadFiles();
    } catch (err) {
      window.alert(`${t("machine.configSaveError")}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(false);
      setBusy(false);
    }
  }

  function handleNewFile() {
    if (!confirmDiscardIfModified()) return;
    const name = window.prompt(t("machine.configNewFileName"), "");
    if (!name) return;
    setSelectedFile(name);
    setOriginalContent("");
    setEditContent("");
    setIsNewFile(true);
    setFileLoading(false);
  }

  async function handleSetActive(name: string) {
    if (busy) return;
    if (!window.confirm(t("machine.configSetActiveConfirm", { name }))) return;
    setBusy(true);
    try {
      await driver.setConfigFilename!(name);
      setActiveConfig(name);
      setRebootPrompt(true);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(name: string) {
    if (busy) return;
    if (!window.confirm(t("machine.configDeleteConfirm", { name }))) return;
    setBusy(true);
    try {
      await driver.deleteLocalFile!(name);
      if (selectedFile === name) {
        setSelectedFile(null);
        setOriginalContent(null);
        setEditContent(null);
      }
      await loadFiles();
    } finally {
      setBusy(false);
    }
  }

  async function handleRename(name: string) {
    if (busy) return;
    const newName = window.prompt(t("machine.configRenamePrompt"), name);
    if (!newName || newName === name) return;
    setBusy(true);
    try {
      await driver.renameLocalFile!(name, newName);
      if (selectedFile === name) {
        setSelectedFile(newName);
      }
      if (activeConfig === name) {
        setActiveConfig(newName);
      }
      await loadFiles();
    } finally {
      setBusy(false);
    }
  }

  async function handleReboot() {
    setBusy(true);
    try {
      await driver.reboot!();
    } finally {
      setBusy(false);
      setRebootPrompt(false);
      onClose();
    }
  }

  function handleClose() {
    if (modified) {
      if (!window.confirm(t("machine.configSaveConfirm", { name: selectedFile ?? "" }))) return;
    }
    onClose();
  }

  const yamlFiles = files.filter(
    (f) => !f.isDir && (f.name.endsWith(".yaml") || f.name.endsWith(".yml")),
  );
  const otherFiles = files.filter(
    (f) => !f.isDir && !f.name.endsWith(".yaml") && !f.name.endsWith(".yml"),
  );

  return createPortal(
    <div className="gcode-modal" role="dialog" aria-modal="true" aria-label={t("machine.configTitle")}>
      <div className="gcode-modal__backdrop" onClick={handleClose} />
      <div className="gcode-modal__panel fluidnc-config-modal">
        <header className="gcode-modal__header">
          <div className="gcode-modal__title-wrap">
            <h2>{t("machine.configTitle")}</h2>
          </div>
          <div className="gcode-modal__actions">
            <button
              type="button"
              className="machine-settings-modal__btn"
              onClick={handleClose}
            >
              {t("machine.configClose")}
            </button>
          </div>
        </header>

        {rebootPrompt ? (
          <div className="fluidnc-config-modal__reboot-bar">
            <span>{t("machine.configRebootHint")}</span>
            <div className="fluidnc-config-modal__reboot-actions">
              <button
                type="button"
                className="machine-settings-modal__btn machine-settings-modal__btn--accent"
                onClick={() => void handleReboot()}
                disabled={busy}
              >
                {t("machine.configRebootNow")}
              </button>
              <button
                type="button"
                className="machine-settings-modal__btn"
                onClick={() => setRebootPrompt(false)}
              >
                {t("machine.configRebootLater")}
              </button>
            </div>
          </div>
        ) : null}

        <div className="fluidnc-config-modal__body">
          {loading ? (
            <div className="fluidnc-config-modal__center">
              <p>{t("machine.configLoading")}</p>
            </div>
          ) : error ? (
            <div className="fluidnc-config-modal__center">
              <p className="fluidnc-config-modal__error-text">{t("machine.configError")}</p>
              <p className="fluidnc-config-modal__error-detail">{error}</p>
              <button
                type="button"
                className="machine-jobs__reload"
                onClick={() => void loadFiles()}
              >
                {t("machine.configRetry")}
              </button>
            </div>
          ) : (
            <>
              <aside className="fluidnc-config-modal__sidebar">
                <div className="fluidnc-config-modal__sidebar-header">
                  <span className="fluidnc-config-modal__sidebar-title">
                    {t("machine.configTitle")}
                  </span>
                  <div className="fluidnc-config-modal__sidebar-actions">
                    {canUpload ? (
                      <button
                        type="button"
                        className="fluidnc-config-modal__refresh"
                        onClick={handleNewFile}
                        title={t("machine.configNewFile")}
                        disabled={busy}
                      >
                        +
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="fluidnc-config-modal__refresh"
                      onClick={() => void loadFiles()}
                      title={t("machine.configRefresh")}
                      disabled={busy}
                    >
                      ↻
                    </button>
                  </div>
                </div>

                {yamlFiles.length === 0 && otherFiles.length === 0 ? (
                  <p className="fluidnc-config-modal__no-files">{t("machine.configNoFiles")}</p>
                ) : null}

                <ul className="fluidnc-config-modal__file-list">
                  {yamlFiles.map((f) => {
                    const isActive = f.name === activeConfig;
                    const isSelected = f.name === selectedFile;
                    return (
                      <li
                        key={f.name}
                        className={`fluidnc-config-modal__file${isSelected ? " fluidnc-config-modal__file--selected" : ""}${isActive ? " fluidnc-config-modal__file--active" : ""}`}
                        onClick={() => void loadFileContent(f.name)}
                      >
                        <div className="fluidnc-config-modal__file-info">
                          <span className="fluidnc-config-modal__file-name">{f.name}</span>
                          <span className="fluidnc-config-modal__file-size">{formatSize(f.size)}</span>
                        </div>
                        <div className="fluidnc-config-modal__file-actions">
                          {isActive ? (
                            <span
                              className="fluidnc-config-modal__active-btn"
                              title={t("machine.configActiveLabel")}
                            >
                              ✓
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="fluidnc-config-modal__file-btn fluidnc-config-modal__file-btn--green"
                              onClick={(e) => { e.stopPropagation(); void handleSetActive(f.name); }}
                              disabled={busy}
                              title={t("machine.configSetActive")}
                            >
                              ✓
                            </button>
                          )}
                          <button
                            type="button"
                            className="fluidnc-config-modal__file-btn"
                            onClick={(e) => { e.stopPropagation(); void handleRename(f.name); }}
                            disabled={busy}
                            title={t("machine.configRename")}
                          >
                            ✎
                          </button>
                          <button
                            type="button"
                            className="fluidnc-config-modal__file-btn fluidnc-config-modal__file-btn--danger"
                            onClick={(e) => { e.stopPropagation(); void handleDelete(f.name); }}
                            disabled={busy || isActive}
                            title={t("machine.configDelete")}
                          >
                            ✕
                          </button>
                        </div>
                      </li>
                    );
                  })}
                  {otherFiles.length > 0 ? (
                    <>
                      <li className="fluidnc-config-modal__separator" />
                      {otherFiles.map((f) => (
                        <li
                          key={f.name}
                          className={`fluidnc-config-modal__file${f.name === selectedFile ? " fluidnc-config-modal__file--selected" : ""}`}
                          onClick={() => void loadFileContent(f.name)}
                        >
                          <div className="fluidnc-config-modal__file-info">
                            <span className="fluidnc-config-modal__file-name fluidnc-config-modal__file-name--other">
                              {f.name}
                            </span>
                            <span className="fluidnc-config-modal__file-size">{formatSize(f.size)}</span>
                          </div>
                        </li>
                      ))}
                    </>
                  ) : null}
                </ul>

                {fsInfo ? (
                  <div className="fluidnc-config-modal__fs-info">
                    {t("machine.configSpace", {
                      free: formatSize(fsInfo.freeBytes),
                      total: formatSize(fsInfo.totalBytes),
                    })}
                  </div>
                ) : null}
              </aside>

              <div className="fluidnc-config-modal__content">
                {selectedFile === null ? (
                  <div className="fluidnc-config-modal__center">
                    <p className="fluidnc-config-modal__placeholder">
                      ← {t("machine.configActive")}
                    </p>
                  </div>
                ) : fileLoading ? (
                  <div className="fluidnc-config-modal__center">
                    <p>{t("machine.configLoading")}</p>
                  </div>
                ) : (
                  <>
                    <div className="fluidnc-config-modal__content-header">
                      <span className="fluidnc-config-modal__content-title">
                        {selectedFile}
                        {modified ? (
                          <span className="fluidnc-config-modal__modified-dot" title="Modified">●</span>
                        ) : null}
                      </span>
                      {canUpload ? (
                        <button
                          type="button"
                          className="machine-settings-modal__btn machine-settings-modal__btn--accent"
                          onClick={() => void handleSave()}
                          disabled={saving || (!modified && !isNewFile)}
                        >
                          {saving ? t("machine.configSaving") : t("machine.configSave")}
                        </button>
                      ) : null}
                    </div>
                    <textarea
                      className="fluidnc-config-modal__code"
                      value={editContent ?? ""}
                      onChange={canUpload ? (e) => setEditContent(e.target.value) : undefined}
                      readOnly={!canUpload}
                      spellCheck={false}
                      wrap="off"
                    />
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

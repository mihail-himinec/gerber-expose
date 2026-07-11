import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";

import {
  grblSettingHint,
  grblSettingLabel,
  parseGrblBuildInfo,
  parseGrblSettings,
  type GrblSettingEntry,
} from "../lib/grbl/grblSettings";
import type { MachineDriver } from "../lib/machine";
import { useI18n } from "../i18n";

interface MachineSettingsModalProps {
  driver: MachineDriver;
  disabled?: boolean;
  onClose: () => void;
}

type RowStatus = "idle" | "saving" | "saved" | "error";

interface DraftRow {
  id: number;
  original: string;
  draft: string;
  status: RowStatus;
  error: string | null;
}

export function MachineSettingsModal({
  driver,
  disabled = false,
  onClose,
}: MachineSettingsModalProps) {
  const { t, locale } = useI18n();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [buildInfo, setBuildInfo] = useState<string[]>([]);
  const [rows, setRows] = useState<DraftRow[]>([]);
  const [filter, setFilter] = useState("");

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
    let cancelled = false;

    async function load() {
      if (!driver.sendCommandCollect) {
        setLoadError(t("machine.settingsLoadError"));
        setLoading(false);
        return;
      }
      setLoading(true);
      setLoadError(null);
      try {
        const [infoLines, settingLines] = await Promise.all([
          driver.sendCommandCollect("$I"),
          driver.sendCommandCollect("$$"),
        ]);
        if (cancelled) {
          return;
        }
        setBuildInfo(parseGrblBuildInfo(infoLines).lines);
        setRows(
          parseGrblSettings(settingLines).map((entry) => ({
            id: entry.id,
            original: entry.value,
            draft: entry.value,
            status: "idle" as const,
            error: null,
          })),
        );
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : t("machine.settingsLoadError"));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [driver, t]);

  const visibleRows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) {
      return rows;
    }
    return rows.filter((row) => {
      const label = grblSettingLabel(row.id, locale).toLowerCase();
      const hint = grblSettingHint(row.id, locale)?.toLowerCase() ?? "";
      return (
        String(row.id).includes(q) ||
        row.draft.toLowerCase().includes(q) ||
        label.includes(q) ||
        hint.includes(q)
      );
    });
  }, [rows, filter, locale]);

  function updateDraft(id: number, draft: string) {
    setRows((prev) =>
      prev.map((row) =>
        row.id === id ? { ...row, draft, status: "idle", error: null } : row,
      ),
    );
  }

  async function applyRow(id: number) {
    const row = rows.find((r) => r.id === id);
    if (!row || row.draft === row.original || disabled) {
      return;
    }
    const value = row.draft.trim();
    if (!value) {
      return;
    }

    setRows((prev) =>
      prev.map((r) => (r.id === id ? { ...r, status: "saving", error: null } : r)),
    );

    try {
      await driver.sendLine(`$${id}=${value}`);
      setRows((prev) =>
        prev.map((r) =>
          r.id === id
            ? { ...r, original: value, draft: value, status: "saved", error: null }
            : r,
        ),
      );
      window.setTimeout(() => {
        setRows((prev) =>
          prev.map((r) => (r.id === id && r.status === "saved" ? { ...r, status: "idle" } : r)),
        );
      }, 1600);
    } catch (err) {
      setRows((prev) =>
        prev.map((r) =>
          r.id === id
            ? {
                ...r,
                status: "error",
                error: err instanceof Error ? err.message : t("machine.settingsApplyError"),
              }
            : r,
        ),
      );
    }
  }

  async function reload() {
    if (!driver.sendCommandCollect || disabled) {
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [infoLines, settingLines] = await Promise.all([
        driver.sendCommandCollect("$I"),
        driver.sendCommandCollect("$$"),
      ]);
      setBuildInfo(parseGrblBuildInfo(infoLines).lines);
      setRows(
        parseGrblSettings(settingLines).map((entry: GrblSettingEntry) => ({
          id: entry.id,
          original: entry.value,
          draft: entry.value,
          status: "idle" as const,
          error: null,
        })),
      );
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t("machine.settingsLoadError"));
    } finally {
      setLoading(false);
    }
  }

  return createPortal(
    <div
      className="gcode-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="machine-settings-title"
    >
      <div className="gcode-modal__backdrop" onClick={onClose} />
      <div
        className="gcode-modal__panel machine-settings-modal"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="gcode-modal__header">
          <div className="gcode-modal__title-wrap">
            <h2 id="machine-settings-title">{t("machine.settingsTitle")}</h2>
            {buildInfo.length > 0 ? (
              <span className="gcode-modal__meta">{buildInfo.join(" · ")}</span>
            ) : null}
          </div>
          <div className="gcode-modal__actions machine-settings-modal__actions">
            <button
              type="button"
              className="machine-settings-modal__btn"
              onClick={() => void reload()}
              disabled={disabled || loading}
            >
              {loading ? t("machine.settingsLoading") : t("machine.settingsReload")}
            </button>
            <button
              type="button"
              className="machine-settings-modal__btn machine-settings-modal__btn--ghost"
              onClick={onClose}
            >
              {t("machine.settingsClose")}
            </button>
          </div>
        </header>

        <div className="machine-settings-modal__toolbar">
          <input
            type="search"
            className="machine-settings-modal__filter"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder={t("machine.settingsFilter")}
            aria-label={t("machine.settingsFilter")}
          />
        </div>

        {loadError ? <p className="machine-settings-modal__error">{loadError}</p> : null}

        <div className="machine-settings-modal__table-wrap">
          {loading && rows.length === 0 ? (
            <p className="machine-settings-modal__empty">{t("machine.settingsLoading")}</p>
          ) : visibleRows.length === 0 ? (
            <p className="machine-settings-modal__empty">{t("machine.settingsEmpty")}</p>
          ) : (
            <table className="machine-settings-modal__table">
              <thead>
                <tr>
                  <th scope="col">{t("machine.settingsColParam")}</th>
                  <th scope="col">{t("machine.settingsColName")}</th>
                  <th scope="col">{t("machine.settingsColValue")}</th>
                  <th scope="col">{t("machine.settingsApply")}</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => {
                  const dirty = row.draft.trim() !== row.original;
                  const hint = grblSettingHint(row.id, locale);
                  const label = grblSettingLabel(row.id, locale);
                  const hasNamedLabel = label !== `$${row.id}`;
                  return (
                    <tr
                      key={row.id}
                      className={
                        dirty
                          ? "machine-settings-modal__row--dirty"
                          : row.status === "error"
                            ? "machine-settings-modal__row--error"
                            : undefined
                      }
                    >
                      <td className="machine-settings-modal__param">${row.id}</td>
                      <td className="machine-settings-modal__name">
                        {hasNamedLabel ? (
                          <span className="machine-settings-modal__label">{label}</span>
                        ) : (
                          <span className="machine-settings-modal__label machine-settings-modal__label--unknown">
                            {t("machine.settingsUnknownParam")}
                          </span>
                        )}
                        {hint ? (
                          <span className="machine-settings-modal__hint">{hint}</span>
                        ) : !hasNamedLabel ? (
                          <span className="machine-settings-modal__hint">
                            {t("machine.settingsUnknownHint", { id: row.id })}
                          </span>
                        ) : null}
                        {row.error ? (
                          <span className="machine-settings-modal__row-error">{row.error}</span>
                        ) : null}
                      </td>
                      <td>
                        <input
                          className="machine-settings-modal__input"
                          value={row.draft}
                          disabled={disabled || row.status === "saving"}
                          onChange={(event) => updateDraft(row.id, event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              void applyRow(row.id);
                            }
                          }}
                          aria-label={`$${row.id}`}
                        />
                      </td>
                      <td className="machine-settings-modal__action">
                        <button
                          type="button"
                          className={`machine-settings-modal__btn machine-settings-modal__btn--apply${
                            dirty ? " machine-settings-modal__btn--accent" : ""
                          }${row.status === "saved" ? " machine-settings-modal__btn--ok" : ""}`}
                          disabled={disabled || !dirty || row.status === "saving"}
                          onClick={() => void applyRow(row.id)}
                        >
                          {row.status === "saving"
                            ? t("machine.settingsApplying")
                            : row.status === "saved"
                              ? t("machine.settingsSaved")
                              : t("machine.settingsApply")}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

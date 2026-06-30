import { useState } from "react";

import {
  grblSettingLabel,
  parseGrblBuildInfo,
  parseGrblSettings,
  type GrblSettingEntry,
} from "../lib/grbl/grblSettings";
import type { MachineDriver } from "../lib/machine";
import { useI18n } from "../i18n";

interface MachineSettingsPanelProps {
  driver: MachineDriver;
  disabled?: boolean;
}

export function MachineSettingsPanel({ driver, disabled = false }: MachineSettingsPanelProps) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [buildInfo, setBuildInfo] = useState<string[]>([]);
  const [settings, setSettings] = useState<GrblSettingEntry[]>([]);

  async function handleLoad() {
    if (!driver.sendCommandCollect) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [infoLines, settingLines] = await Promise.all([
        driver.sendCommandCollect("$I"),
        driver.sendCommandCollect("$$"),
      ]);
      setBuildInfo(parseGrblBuildInfo(infoLines).lines);
      setSettings(parseGrblSettings(settingLines));
      setOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("machine.settingsLoadError"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="machine-settings">
      <div className="machine-settings__toolbar">
        <button
          type="button"
          className="machine-settings__load"
          disabled={disabled || loading}
          onClick={() => void handleLoad()}
        >
          {loading ? t("machine.settingsLoading") : t("machine.settingsLoad")}
        </button>
        {settings.length > 0 ? (
          <button
            type="button"
            className="machine-settings__toggle"
            onClick={() => setOpen((prev) => !prev)}
          >
            {open ? t("machine.settingsHide") : t("machine.settingsShow")}
          </button>
        ) : null}
      </div>

      {error ? <p className="machine-settings__error">{error}</p> : null}

      {open && settings.length > 0 ? (
        <div className="machine-settings__body">
          {buildInfo.length > 0 ? (
            <pre className="machine-settings__info">{buildInfo.join("\n")}</pre>
          ) : null}
          <div className="machine-settings__table" role="table" aria-label={t("machine.settingsTitle")}>
            {settings.map((entry) => (
              <div key={entry.id} className="machine-settings__row" role="row">
                <span className="machine-settings__id" role="cell">
                  ${entry.id}
                </span>
                <span className="machine-settings__value" role="cell">
                  {entry.value}
                </span>
                <span className="machine-settings__label" role="cell">
                  {grblSettingLabel(entry.id, locale)}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

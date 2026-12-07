import { formatCoord, type DisplayUnit, unitLabel } from "../lib/viewer/units";
import type { WorkspaceMode } from "../lib/ui/panelPrefs";
import { useI18n } from "../i18n";
import type { MachineStatusChip } from "./AppToolbar";

interface AppStatusBarProps {
  unit: DisplayUnit;
  cursor: { x: number; y: number } | null;
  zoom: number;
  measureMm?: number | null;
  measureAngleDeg?: number | null;
  message: string;
  machineLine?: string | null;
  workspaceMode?: WorkspaceMode;
  hasProject?: boolean;
  /** Present when a project is open — drives tone + offline label; connection details stay in machineLine. */
  chip?: MachineStatusChip | null;
  streaming?: boolean;
  paused?: boolean;
  canPause?: boolean;
  pauseDisabled?: boolean;
  stopDisabled?: boolean;
  canEmergencyStop?: boolean;
  emergencyStopDisabled?: boolean;
  onPauseResume?: () => void;
  onStop?: () => void;
  onEmergencyStop?: () => void;
  onFocusRun?: () => void;
}

export function AppStatusBar({
  unit,
  cursor,
  zoom,
  measureMm = null,
  measureAngleDeg = null,
  message,
  machineLine = null,
  workspaceMode = "path",
  hasProject = false,
  chip = null,
  streaming = false,
  paused = false,
  canPause = false,
  pauseDisabled = true,
  stopDisabled = true,
  canEmergencyStop = false,
  emergencyStopDisabled = true,
  onPauseResume,
  onStop,
  onEmergencyStop,
  onFocusRun,
}: AppStatusBarProps) {
  const { t } = useI18n();
  const suffix = unitLabel(unit);
  const showViewerStats = hasProject;
  const showMachineCtrl = Boolean(chip);
  const pauseLabel = paused ? t("machine.resume") : t("machine.pause");
  const pauseEnabled = canPause || paused;
  // Prefer the existing footer connection/progress line; chip only fills offline.
  const machineLabel = machineLine ?? (chip ? chip.primary : null);
  const showRunActions = streaming || paused;
  const showEmergency = Boolean(canEmergencyStop && (streaming || paused || chip?.connected));

  return (
    <footer className={`app-statusbar app-statusbar--${workspaceMode}`}>
      <span className="app-statusbar-leading">
        {showViewerStats ? (
          <>
            <span className="app-statusbar-zoom">
              {t("status.zoom", { zoom: Math.round(zoom) })}
            </span>
            <span className="app-statusbar-coords">
              X: {cursor ? formatCoord(cursor.x, unit) : "0.000"} {suffix} · Y:{" "}
              {cursor ? formatCoord(cursor.y, unit) : "0.000"} {suffix}
            </span>
            {measureMm != null ? (
              <span className="app-statusbar-measure">
                {t("status.measure", {
                  value: formatCoord(measureMm, unit),
                  unit: suffix,
                })}
              </span>
            ) : null}
            {measureAngleDeg != null ? (
              <span className="app-statusbar-measure">
                {t("status.measureAngle", {
                  value: measureAngleDeg.toFixed(1),
                })}
              </span>
            ) : null}
          </>
        ) : machineLine ? (
          <span className="app-statusbar-machine app-statusbar-machine--lead">{machineLine}</span>
        ) : (
          t(`tabs.${workspaceMode}`)
        )}
      </span>
      <span className="app-statusbar-message">{message}</span>
      <span className="app-statusbar-trailing">
        {showMachineCtrl && chip ? (
          <div
            className={`app-statusbar-machine-ctrl app-statusbar-machine-ctrl--${chip.tone}`}
            role="region"
            aria-label={t("machine.barLabel")}
          >
            <button
              type="button"
              className="app-statusbar-machine-ctrl__status"
              onClick={onFocusRun}
              title={t("tabs.run")}
            >
              <span className="app-statusbar-machine-ctrl__dot" aria-hidden />
              {machineLabel ? (
                <span className="app-statusbar-machine-ctrl__label">{machineLabel}</span>
              ) : null}
            </button>

            {showRunActions || showEmergency ? (
              <span className="app-statusbar-machine-ctrl__actions">
                {showRunActions ? (
                  <>
                    <button
                      type="button"
                      className="app-statusbar-machine-ctrl__btn"
                      onClick={onPauseResume}
                      disabled={pauseDisabled || !pauseEnabled || !streaming}
                      title={pauseLabel}
                      aria-label={pauseLabel}
                    >
                      {paused ? <IconPlay /> : <IconPause />}
                      <span>{pauseLabel}</span>
                    </button>
                    <button
                      type="button"
                      className="app-statusbar-machine-ctrl__btn"
                      onClick={onStop}
                      disabled={stopDisabled || !streaming}
                      title={t("machine.stop")}
                      aria-label={t("machine.stop")}
                    >
                      <IconStop />
                      <span>{t("machine.stop")}</span>
                    </button>
                  </>
                ) : null}
                {showEmergency ? (
                  <button
                    type="button"
                    className="app-statusbar-machine-ctrl__btn app-statusbar-machine-ctrl__btn--estop"
                    onClick={onEmergencyStop}
                    disabled={emergencyStopDisabled}
                    title={t("exposure.liveEmergencyStop")}
                    aria-label={t("exposure.liveEmergencyStop")}
                  >
                    <IconWarning />
                    <span>{t("machine.emergencyStop")}</span>
                  </button>
                ) : null}
              </span>
            ) : null}
          </div>
        ) : showViewerStats && machineLine ? (
          <span className="app-statusbar-machine">{machineLine}</span>
        ) : null}
      </span>
    </footer>
  );
}

function IconPlay() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}

function IconPause() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M6 5h4v14H6V5zm8 0h4v14h-4V5z" />
    </svg>
  );
}

function IconStop() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <rect x="6" y="6" width="12" height="12" rx="1.5" />
    </svg>
  );
}

function IconWarning() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </svg>
  );
}

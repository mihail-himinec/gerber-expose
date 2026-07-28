import { useI18n } from "../i18n";
import type { MachineStatusChip } from "./AppToolbar";

interface MachineBarProps {
  chip: MachineStatusChip | null;
  streaming: boolean;
  paused: boolean;
  canPause: boolean;
  pauseDisabled: boolean;
  stopDisabled: boolean;
  canEmergencyStop: boolean;
  emergencyStopDisabled: boolean;
  jobLabel: string | null;
  progressPercent: number | null;
  onPauseResume: () => void;
  onStop: () => void;
  onEmergencyStop: () => void;
  onFocusRun: () => void;
}

export function MachineBar({
  chip,
  streaming,
  paused,
  canPause,
  pauseDisabled,
  stopDisabled,
  canEmergencyStop,
  emergencyStopDisabled,
  jobLabel,
  progressPercent,
  onPauseResume,
  onStop,
  onEmergencyStop,
  onFocusRun,
}: MachineBarProps) {
  const { t } = useI18n();
  if (!chip) {
    return null;
  }

  const pauseLabel = paused ? t("machine.resume") : t("machine.pause");
  const pauseEnabled = canPause || paused;

  return (
    <div className={`machine-bar machine-bar--${chip.tone}`} role="region" aria-label={t("machine.barLabel")}>
      <button type="button" className="machine-bar__status" onClick={onFocusRun} title={t("tabs.run")}>
        <span className="machine-bar__dot" aria-hidden />
        <span className="machine-bar__status-text">
          <span className="machine-bar__primary">{chip.primary}</span>
          {chip.secondary ? <span className="machine-bar__secondary">{chip.secondary}</span> : null}
        </span>
      </button>

      <div className="machine-bar__job">
        {jobLabel ? <span className="machine-bar__job-name">{jobLabel}</span> : null}
        {progressPercent != null ? (
          <span className="machine-bar__job-pct">{progressPercent}%</span>
        ) : null}
      </div>

      <div className="machine-bar__actions">
        <button
          type="button"
          className="machine-bar__btn"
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
          className="machine-bar__btn"
          onClick={onStop}
          disabled={stopDisabled || !streaming}
          title={t("machine.stop")}
          aria-label={t("machine.stop")}
        >
          <IconStop />
          <span>{t("machine.stop")}</span>
        </button>
        {canEmergencyStop ? (
          <button
            type="button"
            className="machine-bar__btn machine-bar__btn--estop"
            onClick={onEmergencyStop}
            disabled={emergencyStopDisabled}
            title={t("exposure.liveEmergencyStop")}
            aria-label={t("exposure.liveEmergencyStop")}
          >
            <IconWarning />
            <span>{t("machine.emergencyStop")}</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}

function IconPlay() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}

function IconPause() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M6 5h4v14H6V5zm8 0h4v14h-4V5z" />
    </svg>
  );
}

function IconStop() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <rect x="6" y="6" width="12" height="12" rx="1.5" />
    </svg>
  );
}

function IconWarning() {
  return (
    <svg
      width="14"
      height="14"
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

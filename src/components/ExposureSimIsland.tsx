import { useI18n } from "../i18n";

const SIM_SPEEDS = [1, 5, 10, 20, 50] as const;

interface ExposureSimIslandProps {
  playing: boolean;
  progress: number;
  speed: number;
  engraveLengthMm: number;
  feedRate: number;
  disabled?: boolean;
  onPlayPause: () => void;
  onReset: () => void;
  onProgressChange: (progress: number) => void;
  onSpeedChange: (speed: number) => void;
  onClose: () => void;
}

function formatSimDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return "—";
  }
  if (seconds < 60) {
    return `${Math.max(1, Math.ceil(seconds))} s`;
  }
  return `${(seconds / 60).toFixed(1)} min`;
}

export function ExposureSimIsland({
  playing,
  progress,
  speed,
  engraveLengthMm,
  feedRate,
  disabled = false,
  onPlayPause,
  onReset,
  onProgressChange,
  onSpeedChange,
  onClose,
}: ExposureSimIslandProps) {
  const { t } = useI18n();
  const percent = Math.round(progress * 100);
  const durationSec =
    engraveLengthMm > 0 && feedRate > 0 ? (engraveLengthMm / feedRate) * 60 / speed : 0;

  return (
    <div
      className="viewer-island viewer-island--sim"
      role="toolbar"
      aria-label={t("exposure.simToolbar")}
    >
      <button
        type="button"
        className="viewer-island__icon-btn"
        onClick={onPlayPause}
        disabled={disabled}
        title={playing ? t("exposure.simPause") : t("exposure.simPlay")}
        aria-label={playing ? t("exposure.simPause") : t("exposure.simPlay")}
      >
        {playing ? <IconPause /> : <IconPlay />}
      </button>
      <button
        type="button"
        className="viewer-island__icon-btn"
        onClick={onReset}
        disabled={disabled}
        title={t("exposure.simReset")}
        aria-label={t("exposure.simReset")}
      >
        <IconReset />
      </button>

      <span className="viewer-island__sep" aria-hidden />

      <label className="viewer-island__sim-progress">
        <span className="viewer-island__sim-label">{percent}%</span>
        <input
          type="range"
          min={0}
          max={1000}
          step={1}
          value={Math.round(progress * 1000)}
          disabled={disabled}
          aria-label={t("exposure.simProgress")}
          onChange={(e) => onProgressChange(Number(e.target.value) / 1000)}
        />
      </label>

      <span className="viewer-island__sep" aria-hidden />

      <div className="viewer-island__sim-speeds" role="group" aria-label={t("exposure.simSpeed")}>
        {SIM_SPEEDS.map((value) => (
          <button
            key={value}
            type="button"
            className={`viewer-island__speed-btn${speed === value ? " active" : ""}`}
            disabled={disabled}
            onClick={() => onSpeedChange(value)}
            aria-pressed={speed === value}
          >
            ×{value}
          </button>
        ))}
      </div>

      <span className="viewer-island__sim-duration" title={t("exposure.simDurationHint")}>
        {formatSimDuration(durationSec)}
      </span>

      <span className="viewer-island__sep" aria-hidden />

      <button
        type="button"
        className="viewer-island__icon-btn"
        onClick={onClose}
        title={t("exposure.simClose")}
        aria-label={t("exposure.simClose")}
      >
        <IconClose />
      </button>
    </div>
  );
}

function IconPlay() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}

function IconPause() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M6 5h4v14H6V5zm8 0h4v14h-4V5z" />
    </svg>
  );
}

function IconReset() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

function IconClose() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

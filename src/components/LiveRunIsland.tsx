import { memo, useEffect, useRef } from "react";

import { formatElapsed, formatJobDuration } from "../lib/formatDuration";
import { useI18n } from "../i18n";

interface LiveRunIslandProps {
  progress: number;
  /** Estimated total job time from the CAM timing model (seconds). */
  durationSec?: number;
  paused: boolean;
  canPause: boolean;
  pauseDisabled?: boolean;
  onPauseResume: () => void;
  stopDisabled?: boolean;
  onStop: () => void;
  canEmergencyStop?: boolean;
  emergencyStopDisabled?: boolean;
  onEmergencyStop?: () => void;
  showMinimap?: boolean;
  onToggleMinimap?: () => void;
}

function formatPercent(progress: number): string {
  return `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%`;
}

function formatLiveTime(elapsedSec: number, durationSec: number): string {
  const left = formatElapsed(elapsedSec);
  if (durationSec > 0) {
    return `${left} / ${formatJobDuration(durationSec)}`;
  }
  return left;
}

export const LiveRunIsland = memo(function LiveRunIsland({
  progress,
  durationSec = 0,
  paused,
  canPause,
  pauseDisabled = false,
  onPauseResume,
  stopDisabled = false,
  onStop,
  canEmergencyStop = false,
  emergencyStopDisabled = false,
  onEmergencyStop,
  showMinimap = false,
  onToggleMinimap,
}: LiveRunIslandProps) {
  const { t } = useI18n();
  const labelRef = useRef<HTMLSpanElement>(null);
  const fillRef = useRef<HTMLSpanElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const elapsedSecRef = useRef(0);
  const lastTickRef = useRef<number | null>(null);

  function paintTime(): void {
    if (timeRef.current) {
      timeRef.current.textContent = formatLiveTime(elapsedSecRef.current, durationSec);
    }
  }

  useEffect(() => {
    if (paused) {
      lastTickRef.current = null;
      paintTime();
      return;
    }
    lastTickRef.current = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const last = lastTickRef.current ?? now;
      elapsedSecRef.current += (now - last) / 1000;
      lastTickRef.current = now;
      paintTime();
    }, 250);
    return () => window.clearInterval(id);
  }, [paused, durationSec]);

  useEffect(() => {
    const clamped = Math.min(1, Math.max(0, progress));
    if (labelRef.current) {
      labelRef.current.textContent = formatPercent(clamped);
    }
    if (fillRef.current) {
      fillRef.current.style.width = `${clamped * 100}%`;
    }
  }, [progress]);

  const pauseLabel = paused ? t("machine.resume") : t("machine.pause");
  const pauseEnabled = canPause || paused;
  const stopLabel = t("machine.stop");
  const eStopLabel = t("exposure.liveEmergencyStop");

  return (
    <div
      className="viewer-island viewer-island--sim viewer-island--live"
      role="toolbar"
      aria-label={t("exposure.liveToolbar")}
    >
      <button
        type="button"
        className="viewer-island__icon-btn"
        onClick={onPauseResume}
        disabled={pauseDisabled || !pauseEnabled}
        title={pauseLabel}
        aria-label={pauseLabel}
      >
        {paused ? <IconPlay /> : <IconPause />}
      </button>
      <button
        type="button"
        className="viewer-island__icon-btn"
        onClick={onStop}
        disabled={stopDisabled}
        title={stopLabel}
        aria-label={stopLabel}
      >
        <IconStop />
      </button>

      <span className="viewer-island__sep" aria-hidden />

      <div className="viewer-island__sim-progress viewer-island__live-progress">
        <span ref={labelRef} className="viewer-island__sim-label">
          {formatPercent(progress)}
        </span>
        <div
          className="viewer-island__live-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(Math.min(1, Math.max(0, progress)) * 100)}
          aria-label={t("exposure.simProgress")}
        >
          <span ref={fillRef} className="viewer-island__live-bar-fill" />
        </div>
      </div>

      <span
        ref={timeRef}
        className="viewer-island__sim-duration viewer-island__live-duration"
        title={t("exposure.liveDurationHint")}
      >
        {formatLiveTime(0, durationSec)}
      </span>

      {onToggleMinimap ? (
        <>
          <span className="viewer-island__sep" aria-hidden />
          <button
            type="button"
            className={`viewer-island__icon-btn${showMinimap ? " active" : ""}`}
            onClick={onToggleMinimap}
            title={showMinimap ? t("exposure.simMinimapHide") : t("exposure.simMinimapShow")}
            aria-label={showMinimap ? t("exposure.simMinimapHide") : t("exposure.simMinimapShow")}
            aria-pressed={showMinimap}
          >
            <IconCode />
          </button>
        </>
      ) : null}

      {canEmergencyStop && onEmergencyStop ? (
        <>
          <span className="viewer-island__sep" aria-hidden />
          <button
            type="button"
            className="viewer-island__icon-btn viewer-island__icon-btn--danger"
            onClick={onEmergencyStop}
            disabled={emergencyStopDisabled}
            title={eStopLabel}
            aria-label={eStopLabel}
          >
            <IconWarning />
          </button>
        </>
      ) : null}
    </div>
  );
});

LiveRunIsland.displayName = "LiveRunIsland";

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

function IconStop() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <rect x="6" y="6" width="12" height="12" rx="1.5" />
    </svg>
  );
}

function IconCode() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="m16 18 6-6-6-6" />
      <path d="m8 6-6 6 6 6" />
    </svg>
  );
}

function IconWarning() {
  return (
    <svg
      width="16"
      height="16"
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

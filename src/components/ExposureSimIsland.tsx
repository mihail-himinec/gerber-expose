import { forwardRef, memo, useEffect, useImperativeHandle, useRef } from "react";

import { useI18n } from "../i18n";

const SIM_SPEEDS = [1, 5, 10, 20, 50] as const;

export interface ExposureSimIslandHandle {
  setProgress: (progress: number) => void;
  getProgress: () => number;
}

interface ExposureSimIslandProps {
  playing: boolean;
  progress: number;
  speed: number;
  engraveLengthMm: number;
  feedRate: number;
  /** When set, overrides length/feed estimate (G-code timing model). */
  simDurationSec?: number;
  showMinimap?: boolean;
  /** When true, use drill-specific labels (toolbar, duration hint). */
  isDrillMode?: boolean;
  /** When true, use outline-cut labels (toolbar, duration hint). */
  isOutlineMode?: boolean;
  disabled?: boolean;
  onPlayPause: () => void;
  onReset: () => void;
  onProgressChange: (progress: number) => void;
  onSpeedChange: (speed: number) => void;
  onToggleMinimap: () => void;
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

function formatPercent(progress: number): string {
  return `${Math.round(progress * 100)}%`;
}

export const ExposureSimIsland = memo(
  forwardRef<ExposureSimIslandHandle, ExposureSimIslandProps>(function ExposureSimIsland(
    {
      playing,
      progress,
      speed,
      engraveLengthMm,
      feedRate,
      simDurationSec: simDurationSecProp,
      isDrillMode = false,
      isOutlineMode = false,
      showMinimap = false,
      disabled = false,
      onPlayPause,
      onReset,
      onProgressChange,
      onSpeedChange,
      onToggleMinimap,
      onClose,
    },
    ref,
  ) {
    const { t } = useI18n();
    const labelRef = useRef<HTMLSpanElement>(null);
    const rangeRef = useRef<HTMLInputElement>(null);
    const displayProgressRef = useRef(progress);

    function paintProgress(value: number): void {
      displayProgressRef.current = value;
      if (labelRef.current) {
        labelRef.current.textContent = formatPercent(value);
      }
      if (rangeRef.current) {
        rangeRef.current.value = String(Math.round(value * 1000));
      }
    }

    useImperativeHandle(ref, () => ({
      setProgress: paintProgress,
      getProgress: () => displayProgressRef.current,
    }), []);

    // While playing, RAF drives the label via setProgress (ref). Only sync from
    // the controlled prop when it actually changes (pause commit / scrub / reset).
    useEffect(() => {
      paintProgress(progress);
    }, [progress]);

    const durationSec =
      simDurationSecProp != null && simDurationSecProp > 0
        ? simDurationSecProp / speed
        : engraveLengthMm > 0 && feedRate > 0
          ? ((engraveLengthMm / feedRate) * 60) / speed
          : 0;

    return (
      <div
        className="viewer-island viewer-island--sim"
        role="toolbar"
        aria-label={t(
          isOutlineMode
            ? "exposure.simToolbarOutline"
            : isDrillMode
              ? "exposure.simToolbarDrill"
              : "exposure.simToolbar",
        )}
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
          <span ref={labelRef} className="viewer-island__sim-label">
            {formatPercent(progress)}
          </span>
          <input
            ref={rangeRef}
            type="range"
            min={0}
            max={1000}
            step={1}
            defaultValue={Math.round(progress * 1000)}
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

        <span
          className="viewer-island__sim-duration"
          title={t(
            isOutlineMode
              ? "exposure.simDurationHintOutline"
              : isDrillMode
                ? "exposure.simDurationHintDrill"
                : "exposure.simDurationHint",
          )}
        >
          {formatSimDuration(durationSec)}
        </span>

        <span className="viewer-island__sep" aria-hidden />

        <button
          type="button"
          className={`viewer-island__icon-btn${showMinimap ? " active" : ""}`}
          onClick={onToggleMinimap}
          disabled={disabled}
          title={showMinimap ? t("exposure.simMinimapHide") : t("exposure.simMinimapShow")}
          aria-label={showMinimap ? t("exposure.simMinimapHide") : t("exposure.simMinimapShow")}
          aria-pressed={showMinimap}
        >
          <IconCode />
        </button>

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
  }),
);

ExposureSimIsland.displayName = "ExposureSimIsland";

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

function IconCode() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="m16 18 6-6-6-6" />
      <path d="m8 6-6 6 6 6" />
    </svg>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from "react";

import {
  JOG_FEED_DEFAULT,
  JOG_HOLD_DELAY_MS,
  JOG_HOLD_DISTANCE_MM,
  JOG_STEP_OPTIONS,
} from "../lib/grbl/grblJog";
import { useI18n } from "../i18n";
import { Field, Input } from "./ui/FormControls";

/** Z jog column: 4 up + 4 down (mm). Independent of the XY step selector. */
const Z_JOG_UP_MM = [10, 1, 0.1, 0.01] as const;
const Z_JOG_DOWN_MM = [-0.01, -0.1, -1, -10] as const;

function zStepTone(mm: number): "xl" | "lg" | "md" | "sm" {
  const abs = Math.abs(mm);
  if (abs >= 10) {
    return "xl";
  }
  if (abs >= 1) {
    return "lg";
  }
  if (abs >= 0.1) {
    return "md";
  }
  return "sm";
}

function formatZStep(mm: number): string {
  const abs = Math.abs(mm);
  const body = Number.isInteger(abs) ? String(abs) : String(abs);
  return `${mm > 0 ? "+" : "−"}${body}`;
}

/** SVG dial geometry (viewBox units). */
const CX = 50;
const CY = 41;
const RX = 48;
const RY = 39;
const INNER_R = 13.5;
/** Half-gap between segments, degrees. */
const SEG_GAP = 0.9;

interface MachineJogPadProps {
  disabled?: boolean;
  /** When false, center is a non-interactive hub instead of Home. */
  homeEnabled?: boolean;
  onJog: (dx: number, dy: number, dz: number, feed: number) => Promise<void>;
  onJogCancel: () => Promise<void>;
  onHome?: () => Promise<void>;
  onJogComplete?: () => void;
  onJogError?: (err: unknown) => void;
}

interface JogSegment {
  id: string;
  dx: number;
  dy: number;
  /** Center angle in SVG degrees (0 = +X / right, 90 = +Y / down). */
  angle: number;
  kind: "cardinal" | "diag";
  labelKey:
    | "jogYPlus"
    | "jogYMinus"
    | "jogXPlus"
    | "jogXMinus"
    | "jogDiagNE"
    | "jogDiagNW"
    | "jogDiagSE"
    | "jogDiagSW";
  short?: string;
}

const SEGMENTS: JogSegment[] = [
  { id: "yp", dx: 0, dy: 1, angle: -90, kind: "cardinal", labelKey: "jogYPlus", short: "Y+" },
  { id: "ne", dx: 1, dy: 1, angle: -45, kind: "diag", labelKey: "jogDiagNE" },
  { id: "xp", dx: 1, dy: 0, angle: 0, kind: "cardinal", labelKey: "jogXPlus", short: "X+" },
  { id: "se", dx: 1, dy: -1, angle: 45, kind: "diag", labelKey: "jogDiagSE" },
  { id: "ym", dx: 0, dy: -1, angle: 90, kind: "cardinal", labelKey: "jogYMinus", short: "Y−" },
  { id: "sw", dx: -1, dy: -1, angle: 135, kind: "diag", labelKey: "jogDiagSW" },
  { id: "xm", dx: -1, dy: 0, angle: 180, kind: "cardinal", labelKey: "jogXMinus", short: "X−" },
  { id: "nw", dx: -1, dy: 1, angle: 225, kind: "diag", labelKey: "jogDiagNW" },
];

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function ellipsePoint(rx: number, ry: number, deg: number): [number, number] {
  const rad = degToRad(deg);
  return [CX + rx * Math.cos(rad), CY + ry * Math.sin(rad)];
}

/** Donut wedge: elliptical outer rim, circular inner hole. */
function wedgePath(a0: number, a1: number): string {
  const [ox0, oy0] = ellipsePoint(RX, RY, a0);
  const [ox1, oy1] = ellipsePoint(RX, RY, a1);
  const [ix0, iy0] = ellipsePoint(INNER_R, INNER_R, a0);
  const [ix1, iy1] = ellipsePoint(INNER_R, INNER_R, a1);
  const sweep = ((a1 - a0) % 360 + 360) % 360;
  const large = sweep > 180 ? 1 : 0;
  return [
    `M ${ix0.toFixed(2)} ${iy0.toFixed(2)}`,
    `L ${ox0.toFixed(2)} ${oy0.toFixed(2)}`,
    `A ${RX} ${RY} 0 ${large} 1 ${ox1.toFixed(2)} ${oy1.toFixed(2)}`,
    `L ${ix1.toFixed(2)} ${iy1.toFixed(2)}`,
    `A ${INNER_R} ${INNER_R} 0 ${large} 0 ${ix0.toFixed(2)} ${iy0.toFixed(2)}`,
    "Z",
  ].join(" ");
}

function labelPoint(deg: number, radius: number): [number, number] {
  return ellipsePoint(radius, radius * (RY / RX), deg);
}

function unitDirection(dx: number, dy: number, dz: number): { dx: number; dy: number; dz: number } {
  const scale = Math.hypot(dx, dy, dz) || 1;
  return { dx: dx / scale, dy: dy / scale, dz: dz / scale };
}

/** Text sits closer to home; arrow further out — same wedge, no overlap. */
const LABEL_TEXT_R = INNER_R + 8.5;
const LABEL_ARROW_R = INNER_R + 15.5;

const HOME_ICON = (
  <svg className="machine-jog__home-icon" viewBox="0 0 20 20" width="15" height="15" aria-hidden>
    <path
      d="M3.5 9.5 10 4l6.5 5.5M5.5 8.4V16h3v-3.6h3V16h3V8.4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      strokeLinecap="round"
    />
  </svg>
);

export function MachineJogPad({
  disabled = false,
  homeEnabled = false,
  onJog,
  onJogCancel,
  onHome,
  onJogComplete,
  onJogError,
}: MachineJogPadProps) {
  const { t } = useI18n();
  const [step, setStep] = useState<number>(JOG_STEP_OPTIONS[2]);
  const [feed, setFeed] = useState(JOG_FEED_DEFAULT);

  const holdDelayRef = useRef<number | null>(null);
  const activeJogRef = useRef<string | null>(null);
  /** True once continuous hold jog started — release must cancel immediately. */
  const repeatingRef = useRef(false);
  const holdAxisRef = useRef<{ dx: number; dy: number; dz: number } | null>(null);
  /** Bumped on every stop so in-flight $J sends are ignored after release. */
  const sessionRef = useRef(0);

  const disabledRef = useRef(disabled);
  const feedRef = useRef(feed);
  const onJogRef = useRef(onJog);
  const onJogCancelRef = useRef(onJogCancel);
  const onJogCompleteRef = useRef(onJogComplete);
  const onJogErrorRef = useRef(onJogError);
  disabledRef.current = disabled;
  feedRef.current = feed;
  onJogRef.current = onJog;
  onJogCancelRef.current = onJogCancel;
  onJogCompleteRef.current = onJogComplete;
  onJogErrorRef.current = onJogError;

  const segmentPaths = useMemo(
    () =>
      SEGMENTS.map((seg) => {
        const a0 = seg.angle - 22.5 + SEG_GAP;
        const a1 = seg.angle + 22.5 - SEG_GAP;
        const [tx, ty] = labelPoint(seg.angle, LABEL_TEXT_R);
        const [ax, ay] = labelPoint(seg.angle, LABEL_ARROW_R);
        return { seg, d: wedgePath(a0, a1), tx, ty, ax, ay };
      }),
    [],
  );

  const clearHoldDelay = useCallback(() => {
    if (holdDelayRef.current !== null) {
      window.clearTimeout(holdDelayRef.current);
      holdDelayRef.current = null;
    }
  }, []);

  const sendJog = useCallback(async (dx: number, dy: number, dz: number, session: number) => {
    if (disabledRef.current || session !== sessionRef.current) {
      return;
    }
    try {
      await onJogRef.current(dx, dy, dz, feedRef.current);
    } catch (err) {
      if (session !== sessionRef.current) {
        return;
      }
      onJogErrorRef.current?.(err);
      throw err;
    }
  }, []);

  const stopJog = useCallback(() => {
    if (!activeJogRef.current) {
      return;
    }
    const shouldCancel = repeatingRef.current;
    // Invalidate any in-flight sends before/while cancel runs.
    sessionRef.current += 1;
    activeJogRef.current = null;
    repeatingRef.current = false;
    holdAxisRef.current = null;
    clearHoldDelay();

    if (shouldCancel) {
      // Realtime 0x85 — fire immediately, do not await UI/status refresh.
      void onJogCancelRef.current().catch(() => {
        // ignore cancel errors when already idle
      });
    }
    // Defer status poll so cancel is not blocked behind React work.
    window.setTimeout(() => {
      onJogCompleteRef.current?.();
    }, 0);
  }, [clearHoldDelay]);

  const startHoldContinuous = useCallback(() => {
    const axis = holdAxisRef.current;
    if (!axis || !activeJogRef.current) {
      return;
    }
    const session = sessionRef.current;
    repeatingRef.current = true;
    const dir = unitDirection(axis.dx, axis.dy, axis.dz);

    void (async () => {
      // Drop the discrete step jog, then one long move until release cancels.
      try {
        await onJogCancelRef.current();
      } catch {
        // ignore — machine may already be idle
      }
      if (session !== sessionRef.current || !activeJogRef.current) {
        return;
      }
      try {
        await sendJog(
          dir.dx * JOG_HOLD_DISTANCE_MM,
          dir.dy * JOG_HOLD_DISTANCE_MM,
          dir.dz * JOG_HOLD_DISTANCE_MM,
          session,
        );
      } catch {
        if (session === sessionRef.current) {
          stopJog();
        }
      }
    })();
  }, [sendJog, stopJog]);

  const startJogMm = useCallback(
    (dxMm: number, dyMm: number, dzMm: number) => {
      if (disabledRef.current) {
        return;
      }
      const key = `${dxMm}:${dyMm}:${dzMm}`;
      if (activeJogRef.current === key) {
        return;
      }
      sessionRef.current += 1;
      const session = sessionRef.current;
      activeJogRef.current = key;
      repeatingRef.current = false;
      holdAxisRef.current = { dx: dxMm, dy: dyMm, dz: dzMm };
      clearHoldDelay();
      void sendJog(dxMm, dyMm, dzMm, session).catch(() => {
        if (session === sessionRef.current) {
          stopJog();
        }
      });
      holdDelayRef.current = window.setTimeout(() => {
        holdDelayRef.current = null;
        startHoldContinuous();
      }, JOG_HOLD_DELAY_MS);
    },
    [clearHoldDelay, sendJog, startHoldContinuous, stopJog],
  );

  const startJog = useCallback(
    (dx: number, dy: number, dz: number) => {
      startJogMm(dx * step, dy * step, dz * step);
    },
    [startJogMm, step],
  );

  useEffect(() => {
    return () => {
      clearHoldDelay();
      sessionRef.current += 1;
      activeJogRef.current = null;
      repeatingRef.current = false;
      holdAxisRef.current = null;
    };
  }, [clearHoldDelay]);

  function bindJogMm(dxMm: number, dyMm: number, dzMm: number) {
    return {
      onPointerDown: (event: PointerEvent<Element>) => {
        event.preventDefault();
        (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
        startJogMm(dxMm, dyMm, dzMm);
      },
      onPointerUp: () => {
        stopJog();
      },
      onPointerCancel: () => {
        stopJog();
      },
      onLostPointerCapture: () => {
        stopJog();
      },
      onContextMenu: (event: MouseEvent) => {
        event.preventDefault();
      },
    };
  }

  function bindJog(dx: number, dy: number, dz: number) {
    return bindJogMm(dx * step, dy * step, dz * step);
  }

  return (
    <div className="machine-jog">
      <div className="machine-jog__controls">
        <div className="ui-field">
          <span className="ui-field__label">{t("machine.jogStep")}</span>
          <div className="machine-jog__step-row">
            {JOG_STEP_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                className={`machine-tool${step === option ? " machine-tool--active" : ""}`}
                disabled={disabled}
                onClick={() => setStep(option)}
              >
                {option}
              </button>
            ))}
          </div>
        </div>

        <Field label={t("machine.jogFeed")}>
          <Input
            type="number"
            min={1}
            step={100}
            value={feed}
            disabled={disabled}
            onChange={(event) => {
              const next = Number(event.target.value);
              setFeed(Number.isFinite(next) && next > 0 ? next : JOG_FEED_DEFAULT);
            }}
          />
        </Field>
      </div>

      <div className="machine-jog__layout">
        <div className="machine-jog__pad" aria-label={t("machine.jogTitle")}>
          <svg className="machine-jog__dial" viewBox="0 0 100 82" aria-hidden={false}>
            <ellipse
              className="machine-jog__dial-shell"
              cx={CX}
              cy={CY}
              rx={RX}
              ry={RY}
            />
            {segmentPaths.map(({ seg, d, tx, ty, ax, ay }) => {
              const label = t(`machine.${seg.labelKey}`);
              return (
                <g key={seg.id} className={`machine-jog__seg machine-jog__seg--${seg.kind}`}>
                  <path
                    className="machine-jog__seg-hit"
                    d={d}
                    role="button"
                    tabIndex={disabled ? -1 : 0}
                    aria-label={label}
                    aria-disabled={disabled || undefined}
                    {...bindJog(seg.dx, seg.dy, 0)}
                    onKeyDown={(event) => {
                      if (disabled) {
                        return;
                      }
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        startJog(seg.dx, seg.dy, 0);
                      }
                    }}
                    onKeyUp={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        stopJog();
                      }
                    }}
                  />
                  <g className="machine-jog__seg-label" pointerEvents="none">
                    <path
                      className="machine-jog__seg-tri"
                      d={seg.kind === "diag" ? "M0 -3.4 2.9 2.3H-2.9Z" : "M0 -2.5 2.1 1.6H-2.1Z"}
                      transform={`translate(${ax} ${ay}) rotate(${seg.angle + 90})`}
                    />
                    {seg.short ? (
                      <text
                        className="machine-jog__seg-text"
                        x={tx}
                        y={ty}
                        textAnchor="middle"
                        dominantBaseline="central"
                      >
                        {seg.short}
                      </text>
                    ) : null}
                  </g>
                </g>
              );
            })}
            <circle className="machine-jog__dial-inner" cx={CX} cy={CY} r={INNER_R} />
          </svg>

          {homeEnabled && onHome ? (
            <button
              type="button"
              className="machine-jog__home"
              disabled={disabled}
              aria-label={t("machine.home")}
              title={t("machine.home")}
              onClick={() => {
                void onHome();
              }}
            >
              {HOME_ICON}
              <span>{t("machine.jogHomeShort")}</span>
            </button>
          ) : (
            <span className="machine-jog__hub" aria-hidden />
          )}
        </div>

        <div className="machine-jog__z" aria-label={t("machine.jogZAxis")}>
          <div className="machine-jog__z-group machine-jog__z-group--up">
            {Z_JOG_UP_MM.map((mm) => (
              <button
                key={`z+${mm}`}
                type="button"
                className={`machine-jog__btn machine-jog__z-btn machine-jog__z-btn--${zStepTone(mm)}`}
                disabled={disabled}
                aria-label={t("machine.jogZStep", { step: formatZStep(mm) })}
                {...bindJogMm(0, 0, mm)}
              >
                {formatZStep(mm)}
              </button>
            ))}
          </div>
          <div className="machine-jog__z-rule" aria-hidden />
          <div className="machine-jog__z-group machine-jog__z-group--down">
            {Z_JOG_DOWN_MM.map((mm) => (
              <button
                key={`z${mm}`}
                type="button"
                className={`machine-jog__btn machine-jog__z-btn machine-jog__z-btn--${zStepTone(mm)}`}
                disabled={disabled}
                aria-label={t("machine.jogZStep", { step: formatZStep(mm) })}
                {...bindJogMm(0, 0, mm)}
              >
                {formatZStep(mm)}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

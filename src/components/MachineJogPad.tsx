import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";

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

interface JogCell {
  id: string;
  dx: number;
  dy: number;
  kind: "cardinal" | "diag";
  /** CSS grid area name. */
  area: string;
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
  /** Arrow rotation in degrees (0 = up). */
  arrowDeg: number;
}

/** Square 3×3 stick: diagonals in corners, cardinals on edges. */
const JOG_CELLS: JogCell[] = [
  { id: "nw", dx: -1, dy: 1, kind: "diag", area: "nw", labelKey: "jogDiagNW", arrowDeg: -45 },
  { id: "yp", dx: 0, dy: 1, kind: "cardinal", area: "n", labelKey: "jogYPlus", short: "Y+", arrowDeg: 0 },
  { id: "ne", dx: 1, dy: 1, kind: "diag", area: "ne", labelKey: "jogDiagNE", arrowDeg: 45 },
  { id: "xm", dx: -1, dy: 0, kind: "cardinal", area: "w", labelKey: "jogXMinus", short: "X−", arrowDeg: -90 },
  { id: "xp", dx: 1, dy: 0, kind: "cardinal", area: "e", labelKey: "jogXPlus", short: "X+", arrowDeg: 90 },
  { id: "sw", dx: -1, dy: -1, kind: "diag", area: "sw", labelKey: "jogDiagSW", arrowDeg: -135 },
  { id: "ym", dx: 0, dy: -1, kind: "cardinal", area: "s", labelKey: "jogYMinus", short: "Y−", arrowDeg: 180 },
  { id: "se", dx: 1, dy: -1, kind: "diag", area: "se", labelKey: "jogDiagSE", arrowDeg: 135 },
];

function unitDirection(dx: number, dy: number, dz: number): { dx: number; dy: number; dz: number } {
  const scale = Math.hypot(dx, dy, dz) || 1;
  return { dx: dx / scale, dy: dy / scale, dz: dz / scale };
}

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

function JogArrow({ deg }: { deg: number }) {
  return (
    <svg
      className="machine-jog__cell-arrow"
      viewBox="0 0 12 12"
      width="12"
      height="12"
      aria-hidden
      style={{ transform: `rotate(${deg}deg)` }}
    >
      <path d="M6 1.5 10 8.5H2Z" fill="currentColor" />
    </svg>
  );
}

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
    sessionRef.current += 1;
    activeJogRef.current = null;
    repeatingRef.current = false;
    holdAxisRef.current = null;
    clearHoldDelay();

    if (shouldCancel) {
      void onJogCancelRef.current().catch(() => {
        // ignore cancel errors when already idle
      });
    }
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
        <div className="machine-jog__pad" role="group" aria-label={t("machine.jogTitle")}>
          {JOG_CELLS.map((cell) => {
            const label = t(`machine.${cell.labelKey}`);
            return (
              <button
                key={cell.id}
                type="button"
                className={`machine-jog__cell machine-jog__cell--${cell.kind} machine-jog__cell--${cell.area}`}
                style={{ gridArea: cell.area }}
                disabled={disabled}
                aria-label={label}
                title={label}
                {...bindJog(cell.dx, cell.dy, 0)}
                onKeyDown={(event) => {
                  if (disabled) {
                    return;
                  }
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    startJog(cell.dx, cell.dy, 0);
                  }
                }}
                onKeyUp={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    stopJog();
                  }
                }}
              >
                <JogArrow deg={cell.arrowDeg} />
                {cell.short ? <span className="machine-jog__cell-label">{cell.short}</span> : null}
              </button>
            );
          })}

          {homeEnabled && onHome ? (
            <button
              type="button"
              className="machine-jog__cell machine-jog__cell--home"
              style={{ gridArea: "c" }}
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
            <span className="machine-jog__cell machine-jog__cell--hub" style={{ gridArea: "c" }} aria-hidden />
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

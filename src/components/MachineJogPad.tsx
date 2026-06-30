import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";

import { JOG_FEED_DEFAULT, JOG_STEP_OPTIONS } from "../lib/grbl/grblJog";
import { useI18n } from "../i18n";
import { Field, Input } from "./ui/FormControls";

const JOG_REPEAT_MS = 160;

interface MachineJogPadProps {
  disabled?: boolean;
  onJog: (dx: number, dy: number, dz: number, feed: number) => Promise<void>;
  onJogCancel: () => Promise<void>;
  onJogComplete?: () => void;
  onJogError?: (err: unknown) => void;
}

export function MachineJogPad({
  disabled = false,
  onJog,
  onJogCancel,
  onJogComplete,
  onJogError,
}: MachineJogPadProps) {
  const { t } = useI18n();
  const [step, setStep] = useState<number>(JOG_STEP_OPTIONS[2]);
  const [feed, setFeed] = useState(JOG_FEED_DEFAULT);
  const intervalRef = useRef<number | null>(null);
  const activeJogRef = useRef<string | null>(null);

  const clearRepeat = useCallback(() => {
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const stopJog = useCallback(async () => {
    if (!activeJogRef.current) {
      return;
    }
    activeJogRef.current = null;
    clearRepeat();
    try {
      await onJogCancel();
    } catch {
      // ignore cancel errors when already idle
    }
    onJogComplete?.();
  }, [clearRepeat, onJogCancel, onJogComplete]);

  const sendJog = useCallback(
    async (dx: number, dy: number, dz: number) => {
      if (disabled) {
        return;
      }
      try {
        await onJog(dx, dy, dz, feed);
      } catch (err) {
        onJogError?.(err);
        throw err;
      }
    },
    [disabled, feed, onJog, onJogError],
  );

  const startJog = useCallback(
    (dx: number, dy: number, dz: number) => {
      if (disabled) {
        return;
      }
      const key = `${dx}:${dy}:${dz}`;
      if (activeJogRef.current === key) {
        return;
      }
      activeJogRef.current = key;
      void sendJog(dx * step, dy * step, dz * step);
      clearRepeat();
      intervalRef.current = window.setInterval(() => {
        void sendJog(dx * step, dy * step, dz * step).catch(() => {
          void stopJog();
        });
      }, JOG_REPEAT_MS);
    },
    [clearRepeat, disabled, sendJog, step, stopJog],
  );

  useEffect(() => {
    return () => {
      clearRepeat();
      void onJogCancel();
    };
  }, [clearRepeat, onJogCancel]);

  function bindJog(dx: number, dy: number, dz: number, label: string) {
    return {
      type: "button" as const,
      className: "machine-jog__btn",
      disabled,
      "aria-label": label,
      onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        startJog(dx, dy, dz);
      },
      onPointerUp: () => {
        void stopJog();
      },
      onPointerCancel: () => {
        void stopJog();
      },
      onPointerLeave: (event: PointerEvent<HTMLButtonElement>) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
          return;
        }
        void stopJog();
      },
      onContextMenu: (event: MouseEvent) => {
        event.preventDefault();
      },
    };
  }

  return (
    <div className="machine-jog">
      <div className="machine-jog__controls">
        <Field label={t("machine.jogStep")}>
          <div className="machine-jog__step-row">
            {JOG_STEP_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                className={`machine-jog__step${step === option ? " machine-jog__step--active" : ""}`}
                disabled={disabled}
                onClick={() => setStep(option)}
              >
                {option} mm
              </button>
            ))}
          </div>
        </Field>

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
          <div className="machine-jog__row">
            <span className="machine-jog__spacer" />
            <button {...bindJog(0, 1, 0, t("machine.jogYPlus"))}>Y+</button>
            <span className="machine-jog__spacer" />
          </div>
          <div className="machine-jog__row">
            <button {...bindJog(-1, 0, 0, t("machine.jogXMinus"))}>X−</button>
            <span className="machine-jog__center" aria-hidden />
            <button {...bindJog(1, 0, 0, t("machine.jogXPlus"))}>X+</button>
          </div>
          <div className="machine-jog__row">
            <span className="machine-jog__spacer" />
            <button {...bindJog(0, -1, 0, t("machine.jogYMinus"))}>Y−</button>
            <span className="machine-jog__spacer" />
          </div>
        </div>

        <div className="machine-jog__z" aria-label={t("machine.jogZAxis")}>
          <button {...bindJog(0, 0, 1, t("machine.jogZPlus"))}>Z+</button>
          <button {...bindJog(0, 0, -1, t("machine.jogZMinus"))}>Z−</button>
        </div>
      </div>
    </div>
  );
}

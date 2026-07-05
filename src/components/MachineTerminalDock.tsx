import { useCallback, useState, type RefObject } from "react";

import { useI18n } from "../i18n";
import { MachineConsole, type MachineConsoleHandle } from "./MachineConsole";
import { Input } from "./ui/FormControls";

export interface MachineTerminalBinding {
  sendDisabled: boolean;
  sendLine: (line: string) => Promise<void>;
}

interface MachineTerminalDockProps {
  consoleRef: RefObject<MachineConsoleHandle | null>;
  binding: MachineTerminalBinding | null;
  streaming: boolean;
  progressSent: number;
  progressTotal: number;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  height: number;
  onHeightChange: (height: number) => void;
}

const MIN_HEIGHT = 96;
const DEFAULT_MAX_HEIGHT_RATIO = 0.55;

export function MachineTerminalDock({
  consoleRef,
  binding,
  streaming,
  progressSent,
  progressTotal,
  collapsed,
  onCollapsedChange,
  height,
  onHeightChange,
}: MachineTerminalDockProps) {
  const { t } = useI18n();
  const [manualLine, setManualLine] = useState("?");

  const startResize = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      const startY = event.clientY;
      const startHeight = height;
      const maxHeight = Math.max(MIN_HEIGHT, window.innerHeight * DEFAULT_MAX_HEIGHT_RATIO);

      function clamp(value: number) {
        return Math.min(maxHeight, Math.max(MIN_HEIGHT, value));
      }

      function onMove(moveEvent: PointerEvent) {
        onHeightChange(clamp(startHeight + (startY - moveEvent.clientY)));
      }

      function onUp() {
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      }

      document.body.style.cursor = "row-resize";
      document.body.style.userSelect = "none";
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [height, onHeightChange],
  );

  async function handleSend() {
    if (!binding || binding.sendDisabled) {
      return;
    }
    await binding.sendLine(manualLine);
  }

  const sendDisabled = !binding || binding.sendDisabled;

  return (
    <aside
      className={`machine-terminal${collapsed ? " machine-terminal--collapsed" : ""}`}
      style={collapsed ? undefined : { height }}
      aria-label={t("machine.sectionConsole")}
    >
      {!collapsed ? (
        <div
          className="machine-terminal__resize-handle"
          onPointerDown={startResize}
          title={t("panels.resize")}
          role="separator"
          aria-orientation="horizontal"
          aria-label={t("panels.resizeHeight", { title: t("machine.sectionConsole") })}
        />
      ) : null}

      <header className="machine-terminal__header">
        <span className="machine-terminal__title">{t("machine.sectionConsole")}</span>
        {streaming && progressTotal > 0 ? (
          <span className="machine-terminal__progress">
            {t("machine.progress", {
              sent: progressSent,
              total: progressTotal,
              percent: Math.min(100, Math.round((progressSent / progressTotal) * 100)),
            })}
          </span>
        ) : null}
        <button
          type="button"
          className="machine-terminal__toggle"
          onClick={() => onCollapsedChange(!collapsed)}
          title={collapsed ? t("machine.terminalExpand") : t("machine.terminalCollapse")}
          aria-expanded={!collapsed}
          aria-label={collapsed ? t("machine.terminalExpand") : t("machine.terminalCollapse")}
        >
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden>
            <path
              d={collapsed ? "M6 8l4 4 4-4" : "M6 12l4-4 4 4"}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </header>

      <div className="machine-terminal__body" hidden={collapsed}>
        <div className="machine-console-send">
          <Input
            value={manualLine}
            disabled={sendDisabled}
            onChange={(e) => setManualLine(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !sendDisabled) {
                void handleSend();
              }
            }}
          />
          <button type="button" onClick={() => void handleSend()} disabled={sendDisabled}>
            {t("machine.send")}
          </button>
        </div>
        <MachineConsole
          ref={consoleRef}
          emptyLabel={t("machine.consoleEmpty")}
          visible={!collapsed}
        />
      </div>
    </aside>
  );
}

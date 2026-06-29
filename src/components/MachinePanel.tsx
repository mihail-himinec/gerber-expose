import { useCallback, useEffect, useRef, useState } from "react";

import {
  grblAbortStream,
  grblConnect,
  grblDisconnect,
  grblIsConnected,
  grblQueryStatus,
  grblSend,
  grblSoftReset,
  grblStreamGcode,
  grblUnlock,
  listSerialPorts,
  onGrblLine,
  type GrblStatus,
  type StreamProgress,
} from "../lib/grbl/tauriGrbl";
import { buildFrameGcode, type GcodeJob } from "../lib/cam/gcode";
import type { MachineStatusSnapshot } from "../lib/grbl/machineStatus";
import { useI18n } from "../i18n";
import { MachineConnectionModal } from "./MachineConnectionModal";
import { Input } from "./ui/FormControls";

interface MachinePanelProps {
  job: GcodeJob | null;
  onStatusChange?: (snapshot: MachineStatusSnapshot) => void;
}

export function MachinePanel({ job, onStatusChange }: MachinePanelProps) {
  const { t } = useI18n();
  const [ports, setPorts] = useState<string[]>([]);
  const [selectedPort, setSelectedPort] = useState("");
  const [baud, setBaud] = useState(115200);
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState<GrblStatus | null>(null);
  const [consoleLines, setConsoleLines] = useState<string[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [progress, setProgress] = useState<StreamProgress | null>(null);
  const [manualLine, setManualLine] = useState("?");
  const [connectionModalOpen, setConnectionModalOpen] = useState(false);
  const consoleRef = useRef<HTMLPreElement>(null);

  const refreshStatus = useCallback(async () => {
    if (!(await grblIsConnected())) {
      return;
    }
    const next = await grblQueryStatus();
    setStatus(next);
  }, []);

  const refreshPorts = useCallback(async () => {
    const nextPorts = await listSerialPorts();
    setPorts(nextPorts);
    setSelectedPort((current) => current || nextPorts[0] || "");
  }, []);

  useEffect(() => {
    void refreshPorts();
    void grblIsConnected().then(async (isConnected) => {
      setConnected(isConnected);
      if (isConnected) {
        await refreshStatus();
      }
    });

    let unlisten: (() => void) | undefined;
    void onGrblLine((line) => {
      setConsoleLines((prev) => [...prev.slice(-200), line]);
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      unlisten?.();
    };
  }, [refreshPorts, refreshStatus]);

  useEffect(() => {
    onStatusChange?.({
      connected,
      port: selectedPort,
      baud,
      grblState: status?.state ?? null,
      streaming,
      progressSent: progress?.sent ?? 0,
      progressTotal: progress?.total ?? 0,
    });
  }, [connected, selectedPort, baud, status, streaming, progress, onStatusChange]);

  useEffect(() => {
    const node = consoleRef.current;
    if (node) {
      node.scrollTop = node.scrollHeight;
    }
  }, [consoleLines]);

  function log(line: string) {
    setConsoleLines((prev) => [...prev.slice(-200), `> ${line}`]);
  }

  async function handleConnect() {
    if (!selectedPort) {
      return;
    }
    await grblConnect(selectedPort, baud);
    setConnected(true);
    log(`connect ${selectedPort} @ ${baud}`);
    await refreshStatus();
  }

  async function handleDisconnect() {
    await grblDisconnect();
    setConnected(false);
    setStatus(null);
    setProgress(null);
    log("disconnect");
  }

  async function handleSendManual() {
    const response = await grblSend(manualLine);
    log(`${manualLine} -> ${response}`);
  }

  async function handleStatus() {
    await refreshStatus();
  }

  async function handleFrame() {
    if (!job) {
      return;
    }
    const frame = buildFrameGcode(job.bounds);
    await grblStreamGcode(frame, setProgress);
  }

  async function handleRunJob() {
    if (!job) {
      return;
    }
    setStreaming(true);
    try {
      await grblStreamGcode(job.gcode, setProgress);
    } finally {
      setStreaming(false);
    }
  }

  return (
    <div className="panel-pane">
      <div className="machine-pane__status">
        <button
          type="button"
          className={`machine-status-btn${connected ? " machine-status-btn--online" : ""}`}
          onClick={() => setConnectionModalOpen(true)}
          title={t("machine.connectionSettings")}
        >
          <span className="machine-status-btn__dot" aria-hidden />
          {connected ? t("machine.online") : t("machine.offline")}
        </button>
      </div>

      <div className="machine-actions">
        {!connected ? (
          <div className="machine-summary machine-summary--offline">
            <p className="machine-summary__hint">{t("machine.offlineHint")}</p>
            <button
              type="button"
              className="machine-actions__primary"
              onClick={() => setConnectionModalOpen(true)}
            >
              {t("machine.openConnection")}
            </button>
          </div>
        ) : (
          <>
            {!job ? <p className="machine-notice">{t("machine.noJobHint")}</p> : null}

            <p className="machine-actions__label">{t("machine.sectionRun")}</p>
            <div className="machine-actions__secondary">
              <button
                type="button"
                onClick={() => void handleFrame()}
                disabled={!job || streaming}
              >
                {t("machine.frame")}
              </button>
              <button
                type="button"
                className="machine-actions__run"
                onClick={() => void handleRunJob()}
                disabled={!job || streaming}
              >
                {streaming ? t("machine.streaming") : t("machine.runJob")}
              </button>
              <button type="button" onClick={() => void grblAbortStream()} disabled={!streaming}>
                {t("machine.stop")}
              </button>
            </div>

            <p className="machine-actions__label">{t("machine.sectionService")}</p>
            <div className="machine-actions__secondary">
              <button type="button" onClick={() => void grblSoftReset()} disabled={streaming}>
                {t("machine.reset")}
              </button>
              <button type="button" onClick={() => void grblUnlock()} disabled={streaming}>
                {t("machine.unlock")}
              </button>
              <button type="button" onClick={() => void handleStatus()} disabled={streaming}>
                {t("machine.status")}
              </button>
            </div>

            <p className="machine-actions__label">{t("machine.sectionConsole")}</p>
            <div className="machine-console-send">
              <Input
                value={manualLine}
                onChange={(e) => setManualLine(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    void handleSendManual();
                  }
                }}
              />
              <button type="button" onClick={() => void handleSendManual()}>
                {t("machine.send")}
              </button>
            </div>

            <pre ref={consoleRef} className="machine-console">
              {consoleLines.length > 0 ? consoleLines.join("\n") : t("machine.consoleEmpty")}
            </pre>
          </>
        )}
      </div>

      {connectionModalOpen ? (
        <MachineConnectionModal
          ports={ports}
          selectedPort={selectedPort}
          baud={baud}
          connected={connected}
          onPortChange={setSelectedPort}
          onBaudChange={setBaud}
          onRefresh={refreshPorts}
          onConnect={handleConnect}
          onDisconnect={handleDisconnect}
          onClose={() => setConnectionModalOpen(false)}
        />
      ) : null}
    </div>
  );
}

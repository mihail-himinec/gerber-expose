import { useEffect, useState } from "react";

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
import { useI18n } from "../i18n";
import { Field, Input, Select } from "./ui/FormControls";

interface MachinePanelProps {
  job: GcodeJob | null;
}

export function MachinePanel({ job }: MachinePanelProps) {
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

  useEffect(() => {
    void refreshPorts();
    void grblIsConnected().then(setConnected);

    let unlisten: (() => void) | undefined;
    void onGrblLine((line) => {
      setConsoleLines((prev) => [...prev.slice(-200), line]);
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      unlisten?.();
    };
  }, []);

  async function refreshPorts() {
    const nextPorts = await listSerialPorts();
    setPorts(nextPorts);
    if (!selectedPort && nextPorts.length > 0) {
      setSelectedPort(nextPorts[0]);
    }
  }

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
  }

  async function handleDisconnect() {
    await grblDisconnect();
    setConnected(false);
    setStatus(null);
    log("disconnect");
  }

  async function handleSendManual() {
    const response = await grblSend(manualLine);
    log(`${manualLine} -> ${response}`);
  }

  async function handleStatus() {
    const next = await grblQueryStatus();
    setStatus(next);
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
    <section className="panel">
      <header className="panel-header">
        <h2>{t("machine.title")}</h2>
        <span className={connected ? "badge ok" : "badge"}>
          {connected ? t("machine.online") : t("machine.offline")}
        </span>
      </header>

      <div className="form-grid">
        <Select
          label={t("machine.comPort")}
          value={selectedPort}
          options={
            ports.length === 0
              ? [{ value: "", label: t("machine.noPorts"), disabled: true }]
              : ports.map((port) => ({ value: port, label: port }))
          }
          onChange={setSelectedPort}
        />
        <Field label={t("machine.baud")}>
          <Input type="number" value={baud} onChange={(e) => setBaud(Number(e.target.value))} />
        </Field>
      </div>

      <div className="button-row">
        <button type="button" onClick={() => void refreshPorts()}>
          {t("machine.refreshPorts")}
        </button>
        {!connected ? (
          <button type="button" onClick={() => void handleConnect()} disabled={!selectedPort}>
            {t("machine.connect")}
          </button>
        ) : (
          <button type="button" onClick={() => void handleDisconnect()}>
            {t("machine.disconnect")}
          </button>
        )}
        <button type="button" onClick={() => void grblSoftReset()} disabled={!connected}>
          {t("machine.reset")}
        </button>
        <button type="button" onClick={() => void grblUnlock()} disabled={!connected}>
          {t("machine.unlock")}
        </button>
        <button type="button" onClick={() => void handleStatus()} disabled={!connected}>
          {t("machine.status")}
        </button>
      </div>

      <div className="button-row">
        <button type="button" onClick={() => void handleFrame()} disabled={!connected || !job}>
          {t("machine.frame")}
        </button>
        <button
          type="button"
          onClick={() => void handleRunJob()}
          disabled={!connected || !job || streaming}
        >
          {streaming ? t("machine.streaming") : t("machine.runJob")}
        </button>
        <button type="button" onClick={() => void grblAbortStream()} disabled={!streaming}>
          {t("machine.stop")}
        </button>
      </div>

      {status ? (
        <div className="stats">
          <span>{t("machine.state", { state: status.state })}</span>
          {status.mpos ? (
            <span>{t("machine.mpos", { pos: status.mpos.map((v) => v.toFixed(2)).join(", ") })}</span>
          ) : null}
        </div>
      ) : null}

      {progress ? (
        <div className="stats">
          <span>{t("machine.progress", { sent: progress.sent, total: progress.total })}</span>
        </div>
      ) : null}

      <div className="manual-send">
        <Input
          value={manualLine}
          onChange={(e) => setManualLine(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              void handleSendManual();
            }
          }}
        />
        <button type="button" onClick={() => void handleSendManual()} disabled={!connected}>
          {t("machine.send")}
        </button>
      </div>

      <pre className="console">{consoleLines.join("\n")}</pre>
    </section>
  );
}

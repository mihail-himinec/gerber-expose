import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";

import { buildFrameGcode, type GcodeJob } from "../lib/cam/gcode";
import { dialectForFirmware } from "../lib/cam/laserDialect";
import { mapGrblConnectError } from "../lib/grbl/connectErrors";
import { pickDefaultSerialPort } from "../lib/grbl/serialPorts";
import type { MachineStatusSnapshot } from "../lib/grbl/machineStatus";
import {
  checkJobBounds,
  createMachineDriver,
  syncMachineConnection,
  type MachineDriver,
  type MachineProfile,
  type MachineProfilesData,
  type MachineStatus,
  type MachineStreamProgress,
} from "../lib/machine";
import {
  addProfile,
  getActiveProfile,
  loadMachineProfiles,
  removeProfile,
  saveMachineProfiles,
  setActiveProfile,
  upsertProfile,
} from "../lib/machine/profileStore";
import { useI18n } from "../i18n";
import { MachineConnectionModal } from "./MachineConnectionModal";
import { MachineJogPad } from "./MachineJogPad";
import { MachineProfileBar } from "./MachineProfileBar";
import { MachineProfileEditModal } from "./MachineProfileEditModal";
import { MachineSettingsPanel } from "./MachineSettingsPanel";
import { Input } from "./ui/FormControls";

function formatAxisPos(pos?: [number, number, number]): string {
  if (!pos) {
    return "—";
  }
  return `${pos[0].toFixed(2)}, ${pos[1].toFixed(2)}, ${pos[2].toFixed(2)}`;
}

const ICON_PROPS = {
  viewBox: "0 0 20 20",
  width: 17,
  height: 17,
  "aria-hidden": true,
} as const;

const machineIcons = {
  home: (
    <svg {...ICON_PROPS}>
      <path
        d="M3.5 9.5 10 4l6.5 5.5M5.5 8.4V16h3v-3.6h3V16h3V8.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  ),
  setZero: (
    <svg {...ICON_PROPS}>
      <circle cx="10" cy="10" r="5.3" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M10 2.4v3.1M10 14.5v3.1M2.4 10h3.1M14.5 10h3.1"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  ),
  goToZero: (
    <svg {...ICON_PROPS}>
      <path
        d="M15.5 5 8 12.5M8 8v4.5h4.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <path d="M4 16h3M4 16v-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  ),
  frame: (
    <svg {...ICON_PROPS}>
      <rect
        x="3.5"
        y="4.5"
        width="13"
        height="11"
        rx="1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeDasharray="2.6 2"
      />
    </svg>
  ),
  play: (
    <svg {...ICON_PROPS}>
      <path d="M6 4.5 15.5 10 6 15.5Z" fill="currentColor" />
    </svg>
  ),
  stop: (
    <svg {...ICON_PROPS}>
      <rect x="5.5" y="5.5" width="9" height="9" rx="1.5" fill="currentColor" />
    </svg>
  ),
  pause: (
    <svg {...ICON_PROPS}>
      <rect x="6" y="4.5" width="3" height="11" rx="1" fill="currentColor" />
      <rect x="11" y="4.5" width="3" height="11" rx="1" fill="currentColor" />
    </svg>
  ),
  resume: (
    <svg {...ICON_PROPS}>
      <path d="M6 4.5 15.5 10 6 15.5Z" fill="currentColor" />
    </svg>
  ),
  reset: (
    <svg {...ICON_PROPS}>
      <path
        d="M15.5 7A6 6 0 1 0 16 11"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M15.6 3.6V7H12.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  ),
  unlock: (
    <svg {...ICON_PROPS}>
      <rect x="5" y="9" width="10" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M7.5 9V6.6a2.5 2.5 0 0 1 4.8-1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  ),
  status: (
    <svg {...ICON_PROPS}>
      <path
        d="M15.6 6.6A6 6 0 1 0 16.4 10.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M16.4 3.8v3.2h-3.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  ),
};

interface ToolButtonProps {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}

function ToolButton({ label, icon, onClick, disabled }: ToolButtonProps) {
  return (
    <button
      type="button"
      className="machine-tool"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
    >
      {icon}
    </button>
  );
}

interface MachinePanelProps {
  job: GcodeJob | null;
  onStatusChange?: (snapshot: MachineStatusSnapshot) => void;
}

export function MachinePanel({ job, onStatusChange }: MachinePanelProps) {
  const { t } = useI18n();
  const [profilesData, setProfilesData] = useState<MachineProfilesData>(() => loadMachineProfiles());
  const activeProfile = getActiveProfile(profilesData);
  const driver = useMemo(() => createMachineDriver(activeProfile), [activeProfile.firmware]);
  const [ports, setPorts] = useState<string[]>([]);
  const [selectedPort, setSelectedPort] = useState(activeProfile.port);
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState<MachineStatus | null>(null);
  const [consoleLines, setConsoleLines] = useState<string[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState<MachineStreamProgress | null>(null);
  const [manualLine, setManualLine] = useState("?");
  const [connectionModalOpen, setConnectionModalOpen] = useState(false);
  const [profileEditOpen, setProfileEditOpen] = useState(false);
  const [commandBusy, setCommandBusy] = useState(false);
  const consoleRef = useRef<HTMLPreElement>(null);
  const driverRef = useRef<MachineDriver>(driver);

  useEffect(() => {
    driverRef.current = driver;
  }, [driver]);

  const persistProfiles = useCallback((next: MachineProfilesData) => {
    setProfilesData(next);
    saveMachineProfiles(next);
  }, []);

  const updateActiveProfile = useCallback(
    (patch: Partial<MachineProfile>) => {
      const next = upsertProfile(profilesData, { ...activeProfile, ...patch });
      persistProfiles(next);
    },
    [activeProfile, persistProfiles, profilesData],
  );

  const refreshStatus = useCallback(async () => {
    const snapshot = await syncMachineConnection(driverRef.current);
    setConnected(snapshot.connected);
    setStatus(snapshot.status);
    return snapshot.connected;
  }, []);

  const refreshPorts = useCallback(async () => {
    if (!driver.capabilities.listSerialPorts || !driver.listSerialPorts) {
      setPorts([]);
      return;
    }
    if (!isTauri()) {
      setPorts([]);
      setSelectedPort("");
      return;
    }
    try {
      const nextPorts = await driver.listSerialPorts();
      setPorts(nextPorts);
      setSelectedPort((current) => {
        if (activeProfile.port && nextPorts.includes(activeProfile.port)) {
          return activeProfile.port;
        }
        if (current && nextPorts.includes(current)) {
          return current;
        }
        return pickDefaultSerialPort(nextPorts);
      });
    } catch {
      setPorts([]);
      setSelectedPort("");
    }
  }, [activeProfile.port, driver]);

  useEffect(() => {
    void refreshPorts();
    void refreshStatus();

    let unlisten: (() => void) | undefined;
    if (driver.capabilities.lineEvents && driver.subscribeLines) {
      void driver.subscribeLines((line) => {
        setConsoleLines((prev) => [...prev.slice(-200), line]);
      }).then((fn) => {
        unlisten = fn;
      });
    }

    return () => {
      unlisten?.();
    };
  }, [driver, refreshPorts, refreshStatus]);

  useEffect(() => {
    if (activeProfile.port) {
      setSelectedPort((current) => current || activeProfile.port);
    }
  }, [activeProfile.id, activeProfile.port]);

  useEffect(() => {
    if (!connected || commandBusy) {
      return;
    }

    const intervalId = window.setInterval(() => {
      void refreshStatus();
    }, 4000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [connected, commandBusy, refreshStatus]);

  useEffect(() => {
    onStatusChange?.({
      connected,
      port: connected ? selectedPort : "",
      baud: activeProfile.baud,
      grblState: connected ? (status?.state ?? null) : null,
      streaming,
      progressSent: progress?.sent ?? 0,
      progressTotal: progress?.total ?? 0,
      wpos: connected ? (status?.position.wpos ?? null) : null,
      workAreaMm:
        activeProfile.workWidthMm > 0 && activeProfile.workHeightMm > 0
          ? { width: activeProfile.workWidthMm, height: activeProfile.workHeightMm }
          : null,
    });
  }, [
    connected,
    selectedPort,
    activeProfile.baud,
    activeProfile.workWidthMm,
    activeProfile.workHeightMm,
    status,
    streaming,
    progress,
    onStatusChange,
  ]);

  useEffect(() => {
    const node = consoleRef.current;
    if (node) {
      node.scrollTop = node.scrollHeight;
    }
  }, [consoleLines]);

  function log(line: string) {
    setConsoleLines((prev) => [...prev.slice(-200), line.startsWith(">") ? line : `> ${line}`]);
  }

  const handleCommandError = useCallback(
    async (err: unknown) => {
      const message = err instanceof Error ? err.message : t("machine.commandError");
      log(message);
      if (/timeout/i.test(message)) {
        await refreshStatus();
      }
    },
    [refreshStatus, t],
  );

  const runCommand = useCallback(
    async (task: () => Promise<void>) => {
      if (commandBusy) {
        return;
      }
      setCommandBusy(true);
      try {
        await task();
      } catch (err) {
        await handleCommandError(err);
      } finally {
        setCommandBusy(false);
      }
    },
    [commandBusy, handleCommandError],
  );

  async function handleConnect() {
    if (activeProfile.connection === "network") {
      if (!activeProfile.hostUrl.trim()) {
        throw new Error(t("machine.hostUrlRequired"));
      }
      await driver.connect({
        hostUrl: activeProfile.hostUrl.trim(),
        networkPort: activeProfile.networkPort,
      });
    } else {
      if (!isTauri()) {
        throw new Error(t("machine.connectNoDevice"));
      }
      if (!selectedPort) {
        throw new Error(t("machine.connectNoDevice"));
      }
      try {
        await driver.connect({ port: selectedPort, baud: activeProfile.baud });
      } catch (err) {
        throw new Error(mapGrblConnectError(err, t));
      }
    }

    const snapshot = await syncMachineConnection(driver);
    if (!snapshot.connected) {
      throw new Error(t("machine.connectNoResponse"));
    }
    setConnected(true);
    setStatus(snapshot.status);
    updateActiveProfile(
      activeProfile.connection === "serial" ? { port: selectedPort, baud: activeProfile.baud } : {},
    );
    log(`connect ${activeProfile.name}`);
  }

  async function handleDisconnect() {
    await driver.disconnect();
    setConnected(false);
    setStatus(null);
    setProgress(null);
    log("disconnect");
  }

  async function handleSelectProfile(id: string) {
    if (id === activeProfile.id) {
      return;
    }
    if (connected) {
      await handleDisconnect();
    }
    const next = setActiveProfile(profilesData, id);
    persistProfiles(next);
    const profile = getActiveProfile(next);
    setSelectedPort(profile.port);
  }

  async function handleDeleteProfile() {
    if (profilesData.profiles.length <= 1) {
      return;
    }
    if (connected) {
      await handleDisconnect();
    }
    persistProfiles(removeProfile(profilesData, activeProfile.id));
  }

  async function handleSendManual() {
    await runCommand(async () => {
      const response = await driver.sendLine(manualLine);
      log(`${manualLine} -> ${response}`);
    });
  }

  async function handleStatus() {
    await runCommand(async () => {
      await refreshStatus();
    });
  }

  async function handleHome() {
    await runCommand(async () => {
      await driver.home?.();
      await refreshStatus();
    });
  }

  async function handleSetZero() {
    await runCommand(async () => {
      await driver.setWorkZero?.();
      await refreshStatus();
    });
  }

  async function handleGoToZero() {
    await runCommand(async () => {
      await driver.goToZero?.();
    });
  }

  async function handleEmergencyStop() {
    // Bypass the commandBusy guard — this must work mid-stream.
    try {
      await driver.abortStream?.();
    } catch {
      // ignore
    }
    try {
      await driver.emergencyStop?.();
      log("emergency stop");
    } catch (err) {
      await handleCommandError(err);
    } finally {
      setStreaming(false);
      setPaused(false);
      setProgress(null);
      await refreshStatus();
    }
  }

  async function handleFrame() {
    if (!job) {
      return;
    }
    await runCommand(async () => {
      const frame = buildFrameGcode(job.bounds, {
        dialect: dialectForFirmware(activeProfile.firmware),
      });
      await driver.streamGcode(frame, setProgress);
    });
  }

  async function handleRunJob() {
    if (!job) {
      return;
    }
    setStreaming(true);
    setPaused(false);
    setCommandBusy(true);
    try {
      await driver.streamGcode(job.gcode, setProgress);
    } catch (err) {
      await handleCommandError(err);
    } finally {
      setStreaming(false);
      setPaused(false);
      setCommandBusy(false);
    }
  }

  async function handlePauseResume() {
    if (!streaming) {
      return;
    }
    try {
      if (paused) {
        await driver.resumeStream?.();
        setPaused(false);
        log("resume");
      } else {
        await driver.pauseStream?.();
        setPaused(true);
        log("pause");
      }
    } catch (err) {
      await handleCommandError(err);
    }
  }

  async function handleStopJob() {
    setPaused(false);
    try {
      await driver.abortStream?.();
    } catch (err) {
      await handleCommandError(err);
    }
  }

  const machineDisabled = !connected || streaming || commandBusy;

  const boundsWarning = useMemo(
    () =>
      job
        ? checkJobBounds(job.bounds, {
            workWidthMm: activeProfile.workWidthMm,
            workHeightMm: activeProfile.workHeightMm,
          })
        : null,
    [job, activeProfile.workWidthMm, activeProfile.workHeightMm],
  );

  const boundsWarningText = boundsWarning
    ? t(
        boundsWarning.reason === "oversize"
          ? "machine.boundsWarningOversize"
          : "machine.boundsWarningOutside",
        {
          jobW: Math.round(boundsWarning.jobWidthMm),
          jobH: Math.round(boundsWarning.jobHeightMm),
          workW: boundsWarning.workWidthMm,
          workH: boundsWarning.workHeightMm,
        },
      )
    : null;

  return (
    <div className="panel-pane">
      <div className="machine-pane__profiles">
        <MachineProfileBar
          profiles={profilesData.profiles}
          activeProfile={activeProfile}
          connected={connected}
          disabled={streaming || commandBusy}
          onSelectProfile={(id) => void handleSelectProfile(id)}
          onAddProfile={() => persistProfiles(addProfile(profilesData))}
          onDuplicateProfile={() =>
            persistProfiles(
              addProfile(profilesData, {
                name: `${activeProfile.name} (${t("machine.profileCopySuffix")})`,
                firmware: activeProfile.firmware,
                connection: activeProfile.connection,
                port: activeProfile.port,
                hostUrl: activeProfile.hostUrl,
                networkPort: activeProfile.networkPort,
                baud: activeProfile.baud,
                workWidthMm: activeProfile.workWidthMm,
                workHeightMm: activeProfile.workHeightMm,
              }),
            )
          }
          onEditProfile={() => setProfileEditOpen(true)}
          onDeleteProfile={() => void handleDeleteProfile()}
          onConnectClick={() => setConnectionModalOpen(true)}
        />
      </div>

      <div className="machine-actions">

        {connected && driver.capabilities.emergencyStop ? (
          <button
            type="button"
            className="machine-estop"
            onClick={() => void handleEmergencyStop()}
          >
            {t("machine.emergencyStop")}
          </button>
        ) : null}

        {connected && !job ? <p className="machine-notice">{t("machine.noJobHint")}</p> : null}

        <div className={`machine-position${connected ? "" : " machine-position--offline"}`}>
          <div className="machine-position__row">
            <span>{t("machine.positionMpos")}</span>
            <span>{formatAxisPos(status?.position.mpos)}</span>
          </div>
          <div className="machine-position__row">
            <span>{t("machine.positionWpos")}</span>
            <span>{formatAxisPos(status?.position.wpos)}</span>
          </div>
          {connected && status?.state ? (
            <div className="machine-position__row machine-position__row--state">
              <span>{t("machine.state", { state: status.state })}</span>
            </div>
          ) : null}
        </div>

        {driver.capabilities.homing || driver.capabilities.workZero ? (
          <div className="machine-toolbar">
            {driver.capabilities.homing ? (
              <ToolButton
                label={t("machine.home")}
                icon={machineIcons.home}
                onClick={() => void handleHome()}
                disabled={machineDisabled || !driver.home}
              />
            ) : null}
            {driver.capabilities.workZero ? (
              <>
                <ToolButton
                  label={t("machine.setZero")}
                  icon={machineIcons.setZero}
                  onClick={() => void handleSetZero()}
                  disabled={machineDisabled || !driver.setWorkZero}
                />
                <ToolButton
                  label={t("machine.goToZero")}
                  icon={machineIcons.goToZero}
                  onClick={() => void handleGoToZero()}
                  disabled={machineDisabled || !driver.goToZero}
                />
              </>
            ) : null}
            <span className="machine-toolbar__divider" />
            {driver.capabilities.softReset ? (
              <ToolButton
                label={t("machine.reset")}
                icon={machineIcons.reset}
                onClick={() => void runCommand(async () => driver.softReset?.())}
                disabled={machineDisabled}
              />
            ) : null}
            {driver.capabilities.unlock ? (
              <ToolButton
                label={t("machine.unlock")}
                icon={machineIcons.unlock}
                onClick={() => void runCommand(async () => driver.unlock?.())}
                disabled={machineDisabled}
              />
            ) : null}
            <ToolButton
              label={t("machine.status")}
              icon={machineIcons.status}
              onClick={() => void handleStatus()}
              disabled={machineDisabled}
            />
          </div>
        ) : null}

        <MachineJogPad
          disabled={machineDisabled || !driver.capabilities.jog}
          onJog={async (dx, dy, dz, feed) => {
            if (!driver.jog) {
              return;
            }
            await driver.jog({ x: dx, y: dy, z: dz }, feed);
          }}
          onJogCancel={async () => {
            if (driver.jogCancel) {
              await driver.jogCancel();
            }
          }}
          onJogComplete={() => {
            void refreshStatus();
          }}
          onJogError={(err) => {
            void handleCommandError(err);
          }}
        />

        {boundsWarningText ? (
          <p className="machine-notice machine-notice--warning" role="alert">
            {boundsWarningText}
          </p>
        ) : null}
        <div className="machine-run-row">
          <button
            type="button"
            className="machine-run-primary"
            onClick={() => void handleRunJob()}
            disabled={machineDisabled || !job || !driver.capabilities.streamGcode}
          >
            {machineIcons.play}
            <span>{streaming ? t("machine.streaming") : t("machine.runJob")}</span>
          </button>
          <ToolButton
            label={t("machine.frame")}
            icon={machineIcons.frame}
            onClick={() => void handleFrame()}
            disabled={machineDisabled || !job || !driver.capabilities.streamGcode}
          />
          {driver.capabilities.pauseResume ? (
            <ToolButton
              label={paused ? t("machine.resume") : t("machine.pause")}
              icon={paused ? machineIcons.resume : machineIcons.pause}
              onClick={() => void handlePauseResume()}
              disabled={!connected || !streaming}
            />
          ) : null}
          <ToolButton
            label={t("machine.stop")}
            icon={machineIcons.stop}
            onClick={() => void handleStopJob()}
            disabled={!connected || !streaming || !driver.capabilities.abortStream}
          />
        </div>

        {driver.capabilities.firmwareSettings ? (
          <>
            <p className="machine-actions__label">{t("machine.sectionSettings")}</p>
            <MachineSettingsPanel driver={driver} disabled={machineDisabled} />
          </>
        ) : null}

        <p className="machine-actions__label">{t("machine.sectionConsole")}</p>
        <div className="machine-console-send">
          <Input
            value={manualLine}
            disabled={machineDisabled}
            onChange={(e) => setManualLine(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !machineDisabled) {
                void handleSendManual();
              }
            }}
          />
          <button type="button" onClick={() => void handleSendManual()} disabled={machineDisabled}>
            {t("machine.send")}
          </button>
        </div>

        <pre ref={consoleRef} className="machine-console">
          {consoleLines.length > 0 ? consoleLines.join("\n") : t("machine.consoleEmpty")}
        </pre>
      </div>

      {connectionModalOpen ? (
        <MachineConnectionModal
          profile={activeProfile}
          ports={ports}
          selectedPort={selectedPort}
          baud={activeProfile.baud}
          connected={connected}
          onPortChange={setSelectedPort}
          onBaudChange={(baud) => updateActiveProfile({ baud })}
          onHostUrlChange={(hostUrl) => updateActiveProfile({ hostUrl })}
          onNetworkPortChange={(networkPort) => updateActiveProfile({ networkPort })}
          onRefresh={refreshPorts}
          onConnect={handleConnect}
          onDisconnect={handleDisconnect}
          onClose={() => setConnectionModalOpen(false)}
        />
      ) : null}

      {profileEditOpen ? (
        <MachineProfileEditModal
          profile={activeProfile}
          canDelete={profilesData.profiles.length > 1}
          onSave={(profile) => persistProfiles(upsertProfile(profilesData, profile))}
          onDelete={() => void handleDeleteProfile()}
          onClose={() => setProfileEditOpen(false)}
        />
      ) : null}
    </div>
  );
}

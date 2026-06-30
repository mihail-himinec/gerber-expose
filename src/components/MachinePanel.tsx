import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";

import { buildFrameGcode, type GcodeJob } from "../lib/cam/gcode";
import { mapGrblConnectError } from "../lib/grbl/connectErrors";
import { pickDefaultSerialPort } from "../lib/grbl/serialPorts";
import type { MachineStatusSnapshot } from "../lib/grbl/machineStatus";
import {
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
    });
  }, [
    connected,
    selectedPort,
    activeProfile.baud,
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
      await driver.connect({ hostUrl: activeProfile.hostUrl.trim() });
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

  async function handleFrame() {
    if (!job) {
      return;
    }
    await runCommand(async () => {
      const frame = buildFrameGcode(job.bounds);
      await driver.streamGcode(frame, setProgress);
    });
  }

  async function handleRunJob() {
    if (!job) {
      return;
    }
    setStreaming(true);
    setCommandBusy(true);
    try {
      await driver.streamGcode(job.gcode, setProgress);
    } catch (err) {
      await handleCommandError(err);
    } finally {
      setStreaming(false);
      setCommandBusy(false);
    }
  }

  const machineDisabled = !connected || streaming || commandBusy;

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
                baud: activeProfile.baud,
                workWidthMm: activeProfile.workWidthMm,
                workHeightMm: activeProfile.workHeightMm,
              }),
            )
          }
          onEditProfile={() => setProfileEditOpen(true)}
          onDeleteProfile={() => void handleDeleteProfile()}
          onBaudChange={(baud) => updateActiveProfile({ baud })}
          onConnectClick={() => setConnectionModalOpen(true)}
        />
      </div>

      <div className="machine-actions">
        {!connected ? (
          <p className="machine-summary__hint machine-summary__hint--inline">{t("machine.offlineHint")}</p>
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

        <p className="machine-actions__label">{t("machine.sectionJog")}</p>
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

        <p className="machine-actions__label">{t("machine.sectionRun")}</p>
        <div className="machine-actions__secondary">
          <button
            type="button"
            onClick={() => void handleFrame()}
            disabled={machineDisabled || !job || !driver.capabilities.streamGcode}
          >
            {t("machine.frame")}
          </button>
          <button
            type="button"
            className="machine-actions__run"
            onClick={() => void handleRunJob()}
            disabled={machineDisabled || !job || !driver.capabilities.streamGcode}
          >
            {streaming ? t("machine.streaming") : t("machine.runJob")}
          </button>
          <button
            type="button"
            onClick={() => driver.abortStream && void driver.abortStream()}
            disabled={!connected || !streaming || !driver.capabilities.abortStream}
          >
            {t("machine.stop")}
          </button>
        </div>

        <p className="machine-actions__label">{t("machine.sectionService")}</p>
        <div className="machine-actions__secondary">
          <button
            type="button"
            onClick={() => void runCommand(async () => driver.softReset?.())}
            disabled={machineDisabled || !driver.capabilities.softReset}
          >
            {t("machine.reset")}
          </button>
          <button
            type="button"
            onClick={() => void runCommand(async () => driver.unlock?.())}
            disabled={machineDisabled || !driver.capabilities.unlock}
          >
            {t("machine.unlock")}
          </button>
          <button type="button" onClick={() => void handleStatus()} disabled={machineDisabled}>
            {t("machine.status")}
          </button>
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

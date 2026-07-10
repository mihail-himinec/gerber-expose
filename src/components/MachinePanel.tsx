import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";

import { type GcodeJob } from "../lib/cam/gcode";
import type { MachineStatusSnapshot } from "../lib/grbl/machineStatus";
import {
  checkJobBounds,
  useMachineConnection,
  type MachineProfilesData,
  type MachineStreamProgress,
} from "../lib/machine";
import {
  addProfile,
  removeProfile,
  upsertProfile,
} from "../lib/machine/profileStore";
import { useI18n } from "../i18n";
import type { MachineConsoleHandle } from "./MachineConsole";
import { MachineJogPad } from "./MachineJogPad";
import { MachineProfileBar } from "./MachineProfileBar";
import { MachineProfileEditModal } from "./MachineProfileEditModal";
import { MachineSettingsPanel } from "./MachineSettingsPanel";
import type { MachineTerminalBinding } from "./MachineTerminalDock";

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
  profilesData: MachineProfilesData;
  onProfilesChange: (data: MachineProfilesData) => void;
  /** Profile id this panel controls (the operation's assignment). */
  profileId: string;
  /** Reassign this operation to a different profile. */
  onSelectProfile: (id: string) => void;
  job: GcodeJob | null;
  onStatusChange?: (snapshot: MachineStatusSnapshot) => void;
  /** Optional warning shown when both operations target the same profile. */
  sharedWarning?: string | null;
  /** False when this operation tab is hidden — reduces polling and event load. */
  panelActive?: boolean;
  /** Shared bottom terminal canvas — owned by App center stage. */
  consoleRef: RefObject<MachineConsoleHandle | null>;
  /** Registers send/progress controls for the bottom terminal when this panel is active. */
  onTerminalBinding?: (binding: MachineTerminalBinding | null) => void;
  /** Best-effort burn-trail tick — decoupled from GRBL streaming (may lag). */
  onStreamUiFrame?: (progress: MachineStreamProgress | null, streaming: boolean) => void;
}

export function MachinePanel({
  profilesData,
  onProfilesChange,
  profileId,
  onSelectProfile,
  job,
  onStatusChange,
  sharedWarning,
  panelActive = true,
  consoleRef,
  onTerminalBinding,
  onStreamUiFrame,
}: MachinePanelProps) {
  const { t } = useI18n();
  const activeProfile =
    profilesData.profiles.find((p) => p.id === profileId) ?? profilesData.profiles[0];

  const persistProfiles = onProfilesChange;

  const consoleHandleRef = consoleRef;
  const wasStreamingRef = useRef(false);

  const conn = useMachineConnection(activeProfile, {
    panelActive,
    appendConsoleLine: (line) => consoleHandleRef.current?.append(line),
    onStreamUiFrame,
  });
  const {
    driver,
    ports,
    connected,
    status,
    streaming,
    paused,
    progress,
    commandBusy,
    refreshPorts,
    refreshStatus,
    runCommand,
    handleCommandError,
    disconnect,
    home,
    setZero,
    goToZero,
    emergencyStop,
    pauseResume,
    stopJob,
  } = conn;

  const [connectError, setConnectError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [profileEditOpen, setProfileEditOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const pendingStatusRef = useRef<MachineStatusSnapshot | null>(null);
  const statusFlushRef = useRef<number | null>(null);
  const prevStreamingForStatusRef = useRef(false);

  const buildStatusSnapshot = useCallback((): MachineStatusSnapshot => {
    return {
      connected,
      port: connected ? activeProfile.port : "",
      baud: activeProfile.baud,
      tool: activeProfile.tool,
      grblState: connected ? (status?.state ?? null) : null,
      streaming,
      progressSent: progress?.sent ?? 0,
      progressTotal: progress?.total ?? 0,
      wpos: connected ? (status?.position.wpos ?? null) : null,
      workAreaMm:
        activeProfile.workWidthMm > 0 && activeProfile.workHeightMm > 0
          ? { width: activeProfile.workWidthMm, height: activeProfile.workHeightMm }
          : null,
    };
  }, [
    connected,
    activeProfile.port,
    activeProfile.baud,
    activeProfile.tool,
    activeProfile.workWidthMm,
    activeProfile.workHeightMm,
    status,
    streaming,
    progress,
  ]);

  const flushStatus = useCallback(() => {
    statusFlushRef.current = null;
    const snapshot = pendingStatusRef.current;
    if (snapshot) {
      onStatusChange?.(snapshot);
    }
  }, [onStatusChange]);

  // React status for chrome (terminal %, buttons) — batched. Only streaming
  // start/stop is pushed immediately so hatch/live mode flip without waiting a frame.
  useEffect(() => {
    const snapshot = buildStatusSnapshot();
    const streamingEdge = streaming !== prevStreamingForStatusRef.current;
    prevStreamingForStatusRef.current = streaming;

    pendingStatusRef.current = snapshot;

    if (streamingEdge) {
      onStatusChange?.(snapshot);
    }

    if (statusFlushRef.current !== null) {
      return;
    }
    if (typeof requestAnimationFrame === "function") {
      statusFlushRef.current = requestAnimationFrame(flushStatus);
    } else {
      statusFlushRef.current = window.setTimeout(flushStatus, 33);
    }
  }, [buildStatusSnapshot, flushStatus, onStatusChange, streaming, progress]);

  useEffect(() => {
    return () => {
      if (statusFlushRef.current !== null) {
        if (typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(statusFlushRef.current);
        } else {
          window.clearTimeout(statusFlushRef.current);
        }
      }
    };
  }, []);

  useEffect(() => {
    if (streaming && !wasStreamingRef.current) {
      consoleHandleRef.current?.clear();
    }
    wasStreamingRef.current = streaming;
  }, [streaming, consoleHandleRef]);

  async function handleConnect() {
    await conn.connect();
  }

  async function handleDisconnect() {
    await disconnect();
  }

  async function handleConnectClick() {
    if (connected) {
      setConnectError(null);
      await handleDisconnect();
      return;
    }

    setConnecting(true);
    setConnectError(null);
    try {
      await handleConnect();
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : t("machine.connectError"));
    } finally {
      setConnecting(false);
    }
  }

  async function handleSelectProfile(id: string) {
    if (id === activeProfile.id) {
      return;
    }
    if (connected) {
      await handleDisconnect();
    }
    onSelectProfile(id);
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

  async function handleStatus() {
    await runCommand(async () => {
      await refreshStatus();
    });
  }

  async function handleHome() {
    await home();
  }

  async function handleSetZero() {
    await setZero();
  }

  async function handleGoToZero() {
    await goToZero();
  }

  async function handleEmergencyStop() {
    await emergencyStop();
  }

  async function handleFrame() {
    if (!job) {
      return;
    }
    await conn.frame(job);
  }

  async function handleRunJob() {
    if (!job) {
      return;
    }
    await conn.runJob(job);
  }

  async function handlePauseResume() {
    await pauseResume();
  }

  async function handleStopJob() {
    await stopJob();
  }

  const machineDisabled = !connected || streaming || commandBusy;
  const sendLineRef = useRef(conn.sendLine);
  sendLineRef.current = conn.sendLine;

  useEffect(() => {
    if (!panelActive) {
      onTerminalBinding?.(null);
      return;
    }

    onTerminalBinding?.({
      sendDisabled: machineDisabled,
      sendLine: (line) => sendLineRef.current(line),
    });

    return () => {
      onTerminalBinding?.(null);
    };
  }, [panelActive, onTerminalBinding, machineDisabled]);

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
          disabled={streaming || commandBusy || connecting}
          onSelectProfile={(id) => void handleSelectProfile(id)}
          onAddProfile={() => persistProfiles(addProfile(profilesData))}
          onDuplicateProfile={() =>
            persistProfiles(
              addProfile(profilesData, {
                name: `${activeProfile.name} (${t("machine.profileCopySuffix")})`,
                firmware: activeProfile.firmware,
                connection: activeProfile.connection,
                tool: activeProfile.tool,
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
          onConnectClick={() => void handleConnectClick()}
        />
      </div>

      <div className="panel-pane__body">
        {connectError ? (
          <p className="machine-notice machine-notice--warning" role="alert">
            {connectError}
          </p>
        ) : null}

        {connecting ? <p className="machine-notice">{t("machine.connecting")}</p> : null}

        <div className="machine-actions">
          

          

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
              try {
                await driver.jogCancel();
              } catch (err) {
                console.warn("Failed to cancel jog:", err);
              }
            }
          }}
            onJogComplete={() => {
              void refreshStatus();
            }}
            onJogError={(err) => {
              void handleCommandError(err);
            }}
          />

          {driver.capabilities.firmwareSettings ? (
            <div className="machine-settings-block">
              <button
                type="button"
                className={`machine-settings-toggle${settingsOpen ? " machine-settings-toggle--open" : ""}`}
                onClick={() => setSettingsOpen((prev) => !prev)}
                disabled={!connected || commandBusy}
                aria-expanded={settingsOpen}
              >
                <span>{t("machine.sectionSettings")}</span>
                <span>{settingsOpen ? t("machine.settingsHide") : t("machine.settingsShow")}</span>
              </button>
              {settingsOpen ? <MachineSettingsPanel driver={driver} disabled={machineDisabled} /> : null}
            </div>
          ) : null}
        </div>
      </div>

      <div className="panel-pane__footer">
        {connected && driver.capabilities.emergencyStop ? (
          <button
            type="button"
            className="machine-estop"
            style={{ marginBottom: '0.55rem' }}
            onClick={() => void handleEmergencyStop()}
          >
            {t("machine.emergencyStop")}
          </button>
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
      </div>

      {profileEditOpen ? (
        <MachineProfileEditModal
          profile={activeProfile}
          canDelete={profilesData.profiles.length > 1}
          ports={ports}
          onRefreshPorts={refreshPorts}
          onSave={(profile) => persistProfiles(upsertProfile(profilesData, profile))}
          onDelete={() => void handleDeleteProfile()}
          onClose={() => setProfileEditOpen(false)}
        />
      ) : null}
    </div>  );
}

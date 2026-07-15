import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";

import { buildFrameGcode, countStreamLines, type GcodeJob } from "../cam/gcode";
import { dialectForFirmware } from "../cam/laserDialect";
import { mapGrblConnectError } from "../grbl/connectErrors";
import { parseGrblStatusLine } from "../grbl/parseStatusLine";
import { pickDefaultSerialPort } from "../grbl/serialPorts";
import { useI18n } from "../../i18n";
import type { MachineDriver } from "./driver";
import { getDriver } from "./driverRegistry";
import type { MachineProfile } from "./profile";
import { syncMachineConnection } from "./syncConnection";
import { isNotImplementedError, type MachineStatus, type MachineStreamProgress } from "./types";

export interface MachineConnection {
  driver: MachineDriver;
  ports: string[];
  selectedPort: string;
  setSelectedPort: (updater: string | ((current: string) => string)) => void;
  connected: boolean;
  status: MachineStatus | null;
  consoleLines: string[];
  streaming: boolean;
  paused: boolean;
  progress: MachineStreamProgress | null;
  commandBusy: boolean;
  log: (line: string) => void;
  refreshPorts: () => Promise<void>;
  refreshStatus: () => Promise<boolean>;
  runCommand: (task: () => Promise<void>) => Promise<void>;
  handleCommandError: (err: unknown) => Promise<void>;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  sendLine: (line: string) => Promise<void>;
  home: () => Promise<void>;
  setZero: () => Promise<void>;
  goToZero: () => Promise<void>;
  emergencyStop: () => Promise<void>;
  frame: (job: GcodeJob) => Promise<void>;
  runJob: (job: GcodeJob) => Promise<void>;
  pauseResume: () => Promise<void>;
  stopJob: () => Promise<void>;
}

interface UseMachineConnectionOptions {
  /** When false, skip line events and background status polling (inactive operation tab). */
  panelActive?: boolean;
  /** Imperative console append — used for idle/manual lines; streaming is always batched. */
  appendConsoleLine?: (line: string) => void;
  /**
   * Best-effort viewer tick (~1×/frame). GRBL streaming runs in Rust and never
   * waits for this callback — UI may lag or drop frames without affecting the job.
   */
  onStreamUiFrame?: (progress: MachineStreamProgress | null, streaming: boolean) => void;
}

/**
 * Encapsulates a single machine connection (driver resolved from the registry by
 * profile id): connection state, status polling, console, and job streaming.
 * Reusable by every operation panel so each can drive its assigned profile.
 */
export function useMachineConnection(
  profile: MachineProfile,
  options: UseMachineConnectionOptions = {},
): MachineConnection {
  const { t } = useI18n();
  const { panelActive = true, appendConsoleLine, onStreamUiFrame } = options;
  const appendConsoleRef = useRef(appendConsoleLine);
  appendConsoleRef.current = appendConsoleLine;
  const onStreamUiFrameRef = useRef(onStreamUiFrame);
  onStreamUiFrameRef.current = onStreamUiFrame;

  const driver = useMemo(
    () => getDriver(profile),
    [profile.id, profile.firmware, profile.port, profile.hostUrl, profile.networkPort],
  );
  const driverRef = useRef<MachineDriver>(driver);
  useEffect(() => {
    driverRef.current = driver;
  }, [driver]);

  const [ports, setPorts] = useState<string[]>([]);
  const [selectedPort, setSelectedPort] = useState(profile.port);
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState<MachineStatus | null>(null);
  const [consoleLines, setConsoleLines] = useState<string[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState<MachineStreamProgress | null>(null);
  const [commandBusy, setCommandBusy] = useState(false);

  // Stream events from Rust are fire-and-forget — the character-counting streamer
  // never waits for JS. We buffer console/progress/UI here and flush at most once
  // per animation frame so a slow viewer or console cannot back-pressure GRBL I/O.
  const CONSOLE_LIMIT = 200;
  const consoleBufferRef = useRef<string[]>([]);
  const pendingProgressRef = useRef<MachineStreamProgress | null>(null);
  const flushHandleRef = useRef<number | null>(null);
  const lastProgressUiAtRef = useRef(0);
  const lastProgressUiSentRef = useRef(-1);
  const streamingRef = useRef(false);
  /** True while this session's `runJob` owns the stream (not a post-reload reattach). */
  const runJobOwnsStreamRef = useRef(false);
  const panelActiveRef = useRef(panelActive);

  useEffect(() => {
    streamingRef.current = streaming;
  }, [streaming]);

  useEffect(() => {
    panelActiveRef.current = panelActive;
  }, [panelActive]);

  const clearStreamUi = useCallback(() => {
    streamingRef.current = false;
    setStreaming(false);
    setPaused(false);
    setProgress(null);
    setCommandBusy(false);
    pendingProgressRef.current = null;
    lastProgressUiSentRef.current = -1;
    lastProgressUiAtRef.current = 0;
    onStreamUiFrameRef.current?.(null, false);
  }, []);

  const flushStreamBuffers = useCallback(() => {
    flushHandleRef.current = null;
    if (consoleBufferRef.current.length > 0) {
      const incoming = consoleBufferRef.current;
      consoleBufferRef.current = [];
      if (appendConsoleRef.current) {
        for (const line of incoming) {
          appendConsoleRef.current(line);
        }
      } else if (!streamingRef.current) {
        setConsoleLines((prev) => {
          const merged = prev.length > 0 ? [...prev, ...incoming] : incoming;
          return merged.length > CONSOLE_LIMIT ? merged.slice(-CONSOLE_LIMIT) : merged;
        });
      }
    }
    const progress = pendingProgressRef.current;
    // Publish progress to React whenever `sent` advances. Rust already throttles
    // emits (~20 Hz); a second time-gate here dropped updates and left the
    // footer stuck at 0% while the viewer still moved via onStreamUiFrame.
    if (progress && progress.sent !== lastProgressUiSentRef.current) {
      lastProgressUiSentRef.current = progress.sent;
      lastProgressUiAtRef.current = performance.now();
      setProgress(progress);
    }
    onStreamUiFrameRef.current?.(progress, streamingRef.current);
    pendingProgressRef.current = null;
  }, []);

  const scheduleFlush = useCallback(() => {
    if (flushHandleRef.current !== null) {
      return;
    }
    if (typeof requestAnimationFrame === "function") {
      flushHandleRef.current = requestAnimationFrame(flushStreamBuffers);
    } else {
      flushHandleRef.current = window.setTimeout(flushStreamBuffers, 33);
    }
  }, [flushStreamBuffers]);

  const enqueueConsoleLine = useCallback(
    (line: string) => {
      consoleBufferRef.current.push(line);
      // Cap the buffer itself so a long stall can't grow it unbounded.
      if (consoleBufferRef.current.length > CONSOLE_LIMIT) {
        consoleBufferRef.current = consoleBufferRef.current.slice(-CONSOLE_LIMIT);
      }
      scheduleFlush();
    },
    [scheduleFlush],
  );

  const enqueueProgress = useCallback(
    (next: MachineStreamProgress) => {
      pendingProgressRef.current = next;
      scheduleFlush();
    },
    [scheduleFlush],
  );

  useEffect(() => {
    return () => {
      if (flushHandleRef.current !== null) {
        if (typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(flushHandleRef.current);
        } else {
          window.clearTimeout(flushHandleRef.current);
        }
        flushHandleRef.current = null;
      }
    };
  }, []);

  const log = useCallback(
    (line: string) => {
      const formatted = line.startsWith(">") ? line : `> ${line}`;
      if (appendConsoleRef.current && !streamingRef.current) {
        appendConsoleRef.current(formatted);
        return;
      }
      enqueueConsoleLine(formatted);
    },
    [enqueueConsoleLine],
  );

  const refreshStatus = useCallback(async () => {
    const active = driverRef.current;
    try {
      if (!(await active.isConnected())) {
        setConnected(false);
        setStatus(null);
        return false;
      }
      // Routine polls must not use verifyConnection — that disconnects on any
      // transient timeout and freezes MPos/WPos on the last good reading.
      const next = await active.queryStatus();
      setConnected(true);
      setStatus(next);
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/skipped during|port busy/i.test(message)) {
        return true;
      }
      return true;
    }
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
        if (profile.port && nextPorts.includes(profile.port)) {
          return profile.port;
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
  }, [driver, profile.port]);

  useEffect(() => {
    void refreshPorts();
    if (panelActive) {
      void refreshStatus();
    }
  }, [driver, refreshPorts, refreshStatus, panelActive]);

  const wcoCacheRef = useRef<[number, number, number] | null>(null);

  useEffect(() => {
    if (!panelActive) {
      return;
    }

    let disposed = false;
    let unlisten: (() => void) | undefined;

    if (driver.capabilities.lineEvents && driver.subscribeLines) {
      void driver
        .subscribeLines((line) => {
          if (disposed || !panelActiveRef.current) {
            return;
          }
          if (line.includes("<") && line.includes(">")) {
            const parsed = parseGrblStatusLine(line, wcoCacheRef.current);
            if (parsed) {
              const wcoMatch = /WCO:([-\d.]+),([-\d.]+),([-\d.]+)/.exec(line);
              if (wcoMatch) {
                wcoCacheRef.current = [
                  Number(wcoMatch[1]),
                  Number(wcoMatch[2]),
                  Number(wcoMatch[3]),
                ];
              }
              setStatus(parsed);
            }
            // Status reports drive the position UI; keep them out of the console.
            return;
          }
          // During a job stream, ignore per-line console traffic (Rust no longer
          // echoes every G1 either). Only surface errors/alarms.
          if (streamingRef.current) {
            const upper = line.toUpperCase();
            if (!upper.startsWith("ERROR") && !upper.startsWith("ALARM") && !line.startsWith("error:")) {
              return;
            }
          }
          if (appendConsoleRef.current) {
            appendConsoleRef.current(line);
            return;
          }
          enqueueConsoleLine(line);
        })
        .then((fn) => {
          if (disposed) {
            fn();
            return;
          }
          unlisten = fn;
        })
        .catch((err) => {
          if (!isNotImplementedError(err)) {
            console.warn("Failed to subscribe to machine lines:", err);
          }
        });
    }

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [driver, panelActive, enqueueConsoleLine]);

  useEffect(() => {
    if (!panelActive || !connected || !driver.getStreamState) {
      return;
    }

    let disposed = false;
    let unlisten: (() => void) | undefined;
    let pollId: number | undefined;

    const endReattachedStream = () => {
      if (runJobOwnsStreamRef.current) {
        return;
      }
      clearStreamUi();
      if (pollId !== undefined) {
        window.clearInterval(pollId);
        pollId = undefined;
      }
      unlisten?.();
      unlisten = undefined;
    };

    const attachIfStreaming = async () => {
      // This session already drives the stream via `runJob` / `frame`.
      if (runJobOwnsStreamRef.current) {
        return;
      }

      let state;
      try {
        state = await driver.getStreamState!();
      } catch {
        return;
      }
      if (disposed || runJobOwnsStreamRef.current) {
        return;
      }
      if (!state.streaming) {
        return;
      }

      const initial: MachineStreamProgress = {
        sent: state.sent,
        total: state.total,
        line: "",
      };
      streamingRef.current = true;
      setStreaming(true);
      setPaused(state.paused);
      setCommandBusy(true);
      pendingProgressRef.current = initial;
      setProgress(initial);
      onStreamUiFrameRef.current?.(initial, true);
      log("stream: UI reconnected");

      if (driver.subscribeStreamProgress) {
        try {
          unlisten = await driver.subscribeStreamProgress((next) => {
            if (!disposed && !runJobOwnsStreamRef.current) {
              enqueueProgress(next);
            }
          });
        } catch (err) {
          console.warn("Failed to subscribe to stream progress:", err);
        }
      }

      pollId = window.setInterval(() => {
        void (async () => {
          if (disposed || runJobOwnsStreamRef.current) {
            return;
          }
          try {
            const snap = await driver.getStreamState!();
            if (disposed || runJobOwnsStreamRef.current) {
              return;
            }
            if (!snap.streaming) {
              endReattachedStream();
              return;
            }
            setPaused(snap.paused);
            if (snap.total > 0) {
              enqueueProgress({ sent: snap.sent, total: snap.total, line: "" });
            }
          } catch {
            endReattachedStream();
          }
        })();
      }, 500);
    };

    void attachIfStreaming();

    return () => {
      disposed = true;
      if (pollId !== undefined) {
        window.clearInterval(pollId);
      }
      unlisten?.();
    };
  }, [panelActive, connected, driver, clearStreamUi, enqueueProgress, log]);

  useEffect(() => {
    if (profile.port) {
      setSelectedPort((current) => current || profile.port);
    }
  }, [profile.id, profile.port]);

  useEffect(() => {
    if (!panelActive || !connected) {
      return;
    }
    // While streaming, Rust injects `?` and status arrives via line events.
    if (streaming) {
      return;
    }
    const poll = () => {
      void refreshStatus();
    };
    poll();
    const intervalId = window.setInterval(poll, 500);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [panelActive, connected, streaming, refreshStatus]);

  const handleCommandError = useCallback(
    async (err: unknown) => {
      const message =
        err instanceof Error
          ? err.message
          : typeof err === "string" && err.length > 0
            ? err
            : t("machine.commandError");
      log(message);
      if (/timeout/i.test(message)) {
        await refreshStatus();
      }
    },
    [log, refreshStatus, t],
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

  const connect = useCallback(async () => {
    if (profile.connection === "network") {
      if (!profile.hostUrl.trim()) {
        throw new Error(t("machine.hostUrlRequired"));
      }
      await driver.connect({
        hostUrl: profile.hostUrl.trim(),
        networkPort: profile.networkPort,
      });
    } else {
      if (!isTauri()) {
        throw new Error(t("machine.connectNoDevice"));
      }
      const port = profile.port.trim();
      if (!port) {
        throw new Error(t("machine.profilePortRequired"));
      }
      try {
        await driver.connect({ port, baud: profile.baud });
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
    log(`connect ${profile.name}`);
  }, [driver, log, profile, t]);

  const disconnect = useCallback(async () => {
    try {
      await driver.disconnect();
    } catch (err) {
      console.warn("Failed to disconnect:", err);
    }
    setConnected(false);
    setStatus(null);
    setProgress(null);
    log("disconnect");
  }, [driver, log]);

  const sendLine = useCallback(
    async (line: string) => {
      await runCommand(async () => {
        const response = await driver.sendLine(line);
        log(`${line} -> ${response}`);
      });
    },
    [driver, log, runCommand],
  );

  const home = useCallback(async () => {
    await runCommand(async () => {
      await driver.home?.();
      await refreshStatus();
    });
  }, [driver, refreshStatus, runCommand]);

  const setZero = useCallback(async () => {
    await runCommand(async () => {
      await driver.setWorkZero?.();
      await refreshStatus();
    });
  }, [driver, refreshStatus, runCommand]);

  const goToZero = useCallback(async () => {
    await runCommand(async () => {
      await driver.goToZero?.();
    });
  }, [driver, runCommand]);

  const emergencyStop = useCallback(async () => {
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
      runJobOwnsStreamRef.current = false;
      clearStreamUi();
      await refreshStatus();
    }
  }, [clearStreamUi, driver, handleCommandError, log, refreshStatus]);

  const notifyStreamUi = useCallback((progress: MachineStreamProgress | null, streaming: boolean) => {
    onStreamUiFrameRef.current?.(progress, streaming);
  }, []);

  const frame = useCallback(
    async (job: GcodeJob) => {
      await runCommand(async () => {
        const frameGcode = buildFrameGcode(job.bounds, {
          dialect: dialectForFirmware(profile.firmware),
        });
        const initialProgress: MachineStreamProgress = {
          sent: 0,
          total: countStreamLines(frameGcode),
          line: "",
        };
        pendingProgressRef.current = initialProgress;
        setProgress(initialProgress);
        notifyStreamUi(initialProgress, true);
        try {
          await driver.streamGcode(frameGcode, enqueueProgress);
        } finally {
          notifyStreamUi(null, false);
        }
      });
    },
    [driver, enqueueProgress, notifyStreamUi, profile.firmware, runCommand],
  );

  const runJob = useCallback(
    async (job: GcodeJob) => {
      const initialProgress: MachineStreamProgress = {
        sent: 0,
        total: countStreamLines(job.gcode),
        line: "",
      };
      runJobOwnsStreamRef.current = true;
      streamingRef.current = true;
      setStreaming(true);
      setPaused(false);
      lastProgressUiSentRef.current = -1;
      lastProgressUiAtRef.current = 0;
      pendingProgressRef.current = initialProgress;
      setProgress(initialProgress);
      notifyStreamUi(initialProgress, true);
      setCommandBusy(true);
      try {
        await driver.streamGcode(job.gcode, enqueueProgress);
      } catch (err) {
        await handleCommandError(err);
      } finally {
        runJobOwnsStreamRef.current = false;
        streamingRef.current = false;
        setStreaming(false);
        setPaused(false);
        setProgress(null);
        setCommandBusy(false);
        pendingProgressRef.current = null;
        notifyStreamUi(null, false);
        flushStreamBuffers();
        void refreshStatus();
      }
    },
    [driver, enqueueProgress, flushStreamBuffers, handleCommandError, notifyStreamUi, refreshStatus],
  );

  const pauseResume = useCallback(async () => {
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
  }, [driver, handleCommandError, log, paused, streaming]);

  const stopJob = useCallback(async () => {
    setPaused(false);
    try {
      await driver.abortStream?.();
    } catch (err) {
      await handleCommandError(err);
    } finally {
      runJobOwnsStreamRef.current = false;
      clearStreamUi();
    }
    // GRBL needs time after soft-reset before the status register settles.
    // Poll a few times so the chip reflects the real state (Idle / Alarm).
    for (let i = 0; i < 4; i++) {
      await new Promise((r) => setTimeout(r, 200));
      await refreshStatus();
    }
  }, [clearStreamUi, driver, handleCommandError, refreshStatus]);

  return {
    driver,
    ports,
    selectedPort,
    setSelectedPort,
    connected,
    status,
    consoleLines,
    streaming,
    paused,
    progress,
    commandBusy,
    log,
    refreshPorts,
    refreshStatus,
    runCommand,
    handleCommandError,
    connect,
    disconnect,
    sendLine,
    home,
    setZero,
    goToZero,
    emergencyStop,
    frame,
    runJob,
    pauseResume,
    stopJob,
  };
}

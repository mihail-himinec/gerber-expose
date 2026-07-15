/** Supported machine firmware backends. Add new variants here and in `createMachineDriver`. */
export type MachineFirmware = "grbl" | "moonraker";

/** Physical head mounted on the machine — drives the drill-pass postprocessor. */
export type MachineTool = "laser" | "mill";

/**
 * Physical link to the machine — independent of firmware.
 * - `serial`: USB cable or Bluetooth serial (GRBL today)
 * - `network`: Wi‑Fi — Moonraker HTTP/WS, or GRBL-over-TCP (ESP8266 telnet)
 */
export type MachineConnectionKind = "serial" | "network";

export interface MachinePosition {
  mpos?: [number, number, number];
  wpos?: [number, number, number];
}

export interface MachineStatus {
  state: string;
  position: MachinePosition;
  /**
   * SD-card job progress (percent 0..100) — present only while the controller
   * is running a file from the SD card (FluidNC appends `SD:<percent>` to the
   * status report). Used to restore job controls after a UI reload.
   */
  sd?: { percent: number };
}

export interface MachineStreamProgress {
  sent: number;
  total: number;
  line: string;
  response?: string;
}

/** Snapshot of an in-flight G-code stream (for UI reconnect after reload). */
export interface MachineStreamState {
  streaming: boolean;
  paused: boolean;
  sent: number;
  total: number;
}

export interface MachineConnectOptions {
  /** USB / Bluetooth serial port name. */
  port?: string;
  baud?: number;
  /** Moonraker base URL (`http://…`) or GRBL Wi‑Fi host (IP / hostname). */
  hostUrl?: string;
  /** TCP port for GRBL Wi‑Fi bridges (default 23). Ignored by Moonraker. */
  networkPort?: number;
}

export interface MachineJogDelta {
  x: number;
  y: number;
  z: number;
}

export class MachineDriverError extends Error {
  constructor(
    message: string,
    readonly code: "not_implemented" | "not_connected" | "timeout" | "unsupported" | "unknown",
  ) {
    super(message);
    this.name = "MachineDriverError";
  }
}

export function isNotImplementedError(err: unknown): err is MachineDriverError {
  return err instanceof MachineDriverError && err.code === "not_implemented";
}

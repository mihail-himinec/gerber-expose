/** Supported machine firmware backends. Add new variants here and in `createMachineDriver`. */
export type MachineFirmware = "grbl" | "moonraker";

export type MachineConnectionKind = "serial" | "network";

export interface MachinePosition {
  mpos?: [number, number, number];
  wpos?: [number, number, number];
}

export interface MachineStatus {
  state: string;
  position: MachinePosition;
}

export interface MachineStreamProgress {
  sent: number;
  total: number;
  line: string;
  response?: string;
}

export interface MachineConnectOptions {
  port?: string;
  baud?: number;
  hostUrl?: string;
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

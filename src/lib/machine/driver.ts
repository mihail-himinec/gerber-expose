import type {
  MachineConnectOptions,
  MachineFirmware,
  MachineJogDelta,
  MachineStatus,
  MachineStreamProgress,
} from "./types";

/** Feature flags — UI hides controls a driver does not support. */
export interface MachineDriverCapabilities {
  listSerialPorts: boolean;
  jog: boolean;
  jogCancel: boolean;
  streamGcode: boolean;
  abortStream: boolean;
  softReset: boolean;
  unlock: boolean;
  /** GRBL-style $$ / $I EEPROM settings. */
  firmwareSettings: boolean;
  /** Live RX line feed for console panel. */
  lineEvents: boolean;
}

/**
 * Transport adapter for a single machine firmware.
 * Implement one module per backend under `drivers/`.
 */
export interface MachineDriver {
  readonly firmware: MachineFirmware;
  readonly capabilities: MachineDriverCapabilities;

  listSerialPorts?(): Promise<string[]>;
  connect(options: MachineConnectOptions): Promise<void>;
  disconnect(): Promise<void>;
  isConnected(): Promise<boolean>;
  /** Open link + validate the device responds. Returns null when idle / unavailable. */
  verifyConnection(): Promise<MachineStatus | null>;
  queryStatus(): Promise<MachineStatus>;
  sendLine(line: string, waitForAck?: boolean): Promise<string>;
  sendCommandCollect?(command: string): Promise<string[]>;
  streamGcode(
    gcode: string,
    onProgress: (progress: MachineStreamProgress) => void,
  ): Promise<void>;
  abortStream?(): Promise<void>;
  jog?(delta: MachineJogDelta, feedMmMin: number): Promise<void>;
  jogCancel?(): Promise<void>;
  softReset?(): Promise<void>;
  unlock?(): Promise<void>;
  subscribeLines?(callback: (line: string) => void): Promise<() => void>;
}

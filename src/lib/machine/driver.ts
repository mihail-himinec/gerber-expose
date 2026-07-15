import type {
  MachineConnectOptions,
  MachineFirmware,
  MachineJogDelta,
  MachineStatus,
  MachineStreamProgress,
  MachineStreamState,
} from "./types";

/** Feature flags — UI hides controls a driver does not support. */
export interface MachineDriverCapabilities {
  listSerialPorts: boolean;
  jog: boolean;
  jogCancel: boolean;
  streamGcode: boolean;
  abortStream: boolean;
  /** Feed-hold / resume a running stream. */
  pauseResume: boolean;
  softReset: boolean;
  unlock: boolean;
  /** Homing cycle ($H / G28). */
  homing: boolean;
  /** Set work origin at the current position + return to it. */
  workZero: boolean;
  /** Immediate stop (realtime soft-reset / M112). */
  emergencyStop: boolean;
  /** GRBL-style $$ / $I EEPROM settings. */
  firmwareSettings: boolean;
  /** Live RX line feed for console panel. */
  lineEvents: boolean;
  /** SD-card file listing & run (FluidNC `$SD/List`). */
  sdCard: boolean;
  /** LocalFS config management (FluidNC `$LocalFS/*`, `$Config/Filename`). */
  localFs: boolean;
}

export interface SdCardEntry {
  name: string;
  /** Bytes — 0 for directories. */
  size: number;
  isDir: boolean;
}

export interface SdCardInfo {
  files: SdCardEntry[];
  freeBytes: number;
  usedBytes: number;
  totalBytes: number;
}

/** Bytes transferred / total during a file upload (XModem). */
export interface UploadFileProgress {
  sent: number;
  total: number;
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
  /** Feed-hold the running stream (laser off while held). */
  pauseStream?(): Promise<void>;
  /** Resume a feed-held stream. */
  resumeStream?(): Promise<void>;
  /** In-flight stream counters — used to reattach the UI after a reload. */
  getStreamState?(): Promise<MachineStreamState>;
  /** Progress events for a stream started before this UI session. */
  subscribeStreamProgress?(
    callback: (progress: MachineStreamProgress) => void,
  ): Promise<() => void>;
  jog?(delta: MachineJogDelta, feedMmMin: number): Promise<void>;
  jogCancel?(): Promise<void>;
  softReset?(): Promise<void>;
  unlock?(): Promise<void>;
  /** Run the homing cycle. May return before motion completes; poll status. */
  home?(): Promise<void>;
  /** Zero the work coordinate system at the current machine position. */
  setWorkZero?(): Promise<void>;
  /** Rapid back to work origin X0 Y0. */
  goToZero?(): Promise<void>;
  /** Immediate halt (laser/spindle off). Safe to call at any time. */
  emergencyStop?(): Promise<void>;
  subscribeLines?(callback: (line: string) => void): Promise<() => void>;
  /** List files on the controller SD card. */
  listSdFiles?(path?: string): Promise<SdCardInfo>;
  /** Run a file from the controller SD card (controller streams it internally). */
  runSdFile?(path: string): Promise<void>;
  /** Delete a file from the controller SD card. */
  deleteSdFile?(path: string): Promise<void>;

  // --- LocalFS (FluidNC flash filesystem) ---

  /** List files on the controller local flash filesystem. */
  listLocalFiles?(): Promise<SdCardInfo>;
  /** Read a text file from the local filesystem. */
  showLocalFile?(name: string): Promise<string>;
  /** Delete a file from the local filesystem. */
  deleteLocalFile?(name: string): Promise<void>;
  /** Rename a file on the local filesystem. */
  renameLocalFile?(oldName: string, newName: string): Promise<void>;
  /** Get the currently active config filename. */
  getConfigFilename?(): Promise<string>;
  /** Set the active config filename (takes effect after reboot). */
  setConfigFilename?(name: string): Promise<void>;
  /** Reboot the controller. */
  reboot?(): Promise<void>;
  /** Upload (create/overwrite) a file on the local filesystem via XModem. */
  uploadLocalFile?(
    name: string,
    content: string,
    onProgress?: (progress: UploadFileProgress) => void,
  ): Promise<void>;
  uploadSdFile?(
    name: string,
    content: string,
    onProgress?: (progress: UploadFileProgress) => void,
  ): Promise<void>;
}

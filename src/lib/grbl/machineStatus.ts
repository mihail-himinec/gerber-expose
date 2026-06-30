export interface MachineStatusSnapshot {
  connected: boolean;
  port: string;
  baud: number;
  grblState: string | null;
  streaming: boolean;
  progressSent: number;
  progressTotal: number;
  /** Work position (mm) reported by the controller — used for the head marker. */
  wpos: [number, number, number] | null;
  /** Active profile work area (mm) — drawn as bed bounds on the preview. */
  workAreaMm: { width: number; height: number } | null;
}

export const DEFAULT_MACHINE_STATUS: MachineStatusSnapshot = {
  connected: false,
  port: "",
  baud: 115200,
  grblState: null,
  streaming: false,
  progressSent: 0,
  progressTotal: 0,
  wpos: null,
  workAreaMm: null,
};

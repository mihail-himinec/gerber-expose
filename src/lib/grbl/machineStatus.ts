export interface MachineStatusSnapshot {
  connected: boolean;
  port: string;
  baud: number;
  grblState: string | null;
  streaming: boolean;
  progressSent: number;
  progressTotal: number;
}

export const DEFAULT_MACHINE_STATUS: MachineStatusSnapshot = {
  connected: false,
  port: "",
  baud: 115200,
  grblState: null,
  streaming: false,
  progressSent: 0,
  progressTotal: 0,
};

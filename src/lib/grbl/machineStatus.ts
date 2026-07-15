import type { MachineTool } from "../machine/types";

export interface MachineStatusSnapshot {
  connected: boolean;
  port: string;
  baud: number;
  /** Active profile head — laser exposes, mill drills. Drives the drill-pass postprocessor. */
  tool: MachineTool;
  grblState: string | null;
  streaming: boolean;
  paused: boolean;
  progressSent: number;
  progressTotal: number;
  /** Work position (mm) reported by the controller — used for the head marker. */
  wpos: [number, number, number] | null;
  /** Active profile work area (mm) — drawn as bed bounds on the preview. */
  workAreaMm: { width: number; height: number } | null;
  /** True while the controller reports an SD-card job (FluidNC `SD:` field). */
  sdActive: boolean;
  /** SD-card job progress percent (0..100), or null when not running from SD. */
  sdPercent: number | null;
}

export const DEFAULT_MACHINE_STATUS: MachineStatusSnapshot = {
  connected: false,
  port: "",
  baud: 115200,
  tool: "laser",
  grblState: null,
  streaming: false,
  paused: false,
  progressSent: 0,
  progressTotal: 0,
  wpos: null,
  workAreaMm: null,
  sdActive: false,
  sdPercent: null,
};

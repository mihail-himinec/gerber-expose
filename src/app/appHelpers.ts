import type { ViewerTool } from "../components/ViewerToolsIsland";
import type { EngraveChain } from "../lib/cam/serpentine";
import {
  DEFAULT_MACHINE_STATUS,
  type MachineStatusSnapshot,
} from "../lib/grbl/machineStatus";
import type { MachineProfile } from "../lib/machine";

export const EMPTY_CHAINS: EngraveChain[] = [];

export function machineStatusForProfile(profile: MachineProfile | undefined): MachineStatusSnapshot {
  if (!profile) {
    return DEFAULT_MACHINE_STATUS;
  }
  return {
    ...DEFAULT_MACHINE_STATUS,
    tool: profile.tool,
    workAreaMm:
      profile.workWidthMm > 0 && profile.workHeightMm > 0
        ? { width: profile.workWidthMm, height: profile.workHeightMm }
        : null,
  };
}

/** Measure/select tools are not implemented yet — keep the canvas on pan. */
export function coerceViewerTool(tool: ViewerTool | undefined): ViewerTool {
  return tool === "pan" ? "pan" : "pan";
}

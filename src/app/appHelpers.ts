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

/** Pan + measure tools; select from older projects falls back to pan. */
export function coerceViewerTool(tool: ViewerTool | undefined): ViewerTool {
  if (tool === "pan" || tool === "measure-distance" || tool === "measure-angle") {
    return tool;
  }
  return "pan";
}

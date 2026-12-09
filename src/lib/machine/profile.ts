import { newId } from "../id";
import type {
  MachineConnectionKind,
  MachineConnectOptions,
  MachineFirmware,
  MachineTool,
} from "./types";

export interface MachineProfile {
  id: string;
  name: string;
  firmware: MachineFirmware;
  connection: MachineConnectionKind;
  /** Physical head: laser exposes copper, mill drills/cuts with a spindle + Z. */
  tool: MachineTool;
  /** Serial port name (USB / Bluetooth). */
  port: string;
  /** Network address: Moonraker URL (`http://…`) or GRBL Wi‑Fi host. */
  hostUrl: string;
  /** TCP port for GRBL Wi‑Fi (telnet bridge). Moonraker uses the URL port. */
  networkPort: number;
  baud: number;
  workWidthMm: number;
  workHeightMm: number;
}

/** CAM operation that a machine profile can be assigned to. */
export type OperationKind = "exposure" | "mill";

export const OPERATION_KINDS: OperationKind[] = ["exposure", "mill"];

export interface MachineProfilesData {
  version: 2;
  activeId: string;
  /** Which profile drives each operation (exposure = laser, mill = spindle). */
  assignments: Record<OperationKind, string>;
  profiles: MachineProfile[];
}

export const DEFAULT_BAUD = 115200;
export const DEFAULT_GRBL_NETWORK_PORT = 23;

export function createMachineProfile(
  partial: Partial<MachineProfile> & Pick<MachineProfile, "name">,
): MachineProfile {
  const firmware = partial.firmware ?? "grbl";
  return {
    id: newId("machine"),
    firmware,
    connection: partial.connection ?? (firmware === "moonraker" ? "network" : "serial"),
    tool: partial.tool ?? "laser",
    port: "",
    hostUrl: "",
    networkPort: DEFAULT_GRBL_NETWORK_PORT,
    baud: DEFAULT_BAUD,
    workWidthMm: 300,
    workHeightMm: 200,
    ...partial,
  };
}

export function formatWorkArea(profile: MachineProfile): string {
  return `${profile.workWidthMm} × ${profile.workHeightMm}`;
}

export function profileConnectOptions(profile: MachineProfile): MachineConnectOptions {
  if (profile.connection === "network") {
    return { hostUrl: profile.hostUrl, networkPort: profile.networkPort };
  }
  return { port: profile.port, baud: profile.baud };
}

import type { MachineConnectionKind, MachineFirmware } from "./types";

export interface MachineProfile {
  id: string;
  name: string;
  firmware: MachineFirmware;
  connection: MachineConnectionKind;
  /** Serial port name (USB). */
  port: string;
  /** Moonraker base URL, e.g. http://192.168.1.50 */
  hostUrl: string;
  baud: number;
  workWidthMm: number;
  workHeightMm: number;
}

export interface MachineProfilesData {
  version: 2;
  activeId: string;
  profiles: MachineProfile[];
}

export const DEFAULT_BAUD = 115200;

export function createMachineProfile(
  partial: Partial<MachineProfile> & Pick<MachineProfile, "name">,
): MachineProfile {
  const firmware = partial.firmware ?? "grbl";
  return {
    id: crypto.randomUUID(),
    firmware,
    connection: partial.connection ?? (firmware === "moonraker" ? "network" : "serial"),
    port: "",
    hostUrl: "",
    baud: DEFAULT_BAUD,
    workWidthMm: 300,
    workHeightMm: 200,
    ...partial,
  };
}

export function formatWorkArea(profile: MachineProfile): string {
  return `${profile.workWidthMm} × ${profile.workHeightMm}`;
}

export function profileConnectOptions(profile: MachineProfile): {
  port?: string;
  baud?: number;
  hostUrl?: string;
} {
  if (profile.connection === "network") {
    return { hostUrl: profile.hostUrl };
  }
  return { port: profile.port, baud: profile.baud };
}

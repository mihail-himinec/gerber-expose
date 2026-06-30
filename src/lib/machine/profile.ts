import type { MachineConnectionKind, MachineConnectOptions, MachineFirmware } from "./types";

export interface MachineProfile {
  id: string;
  name: string;
  firmware: MachineFirmware;
  connection: MachineConnectionKind;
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

export interface MachineProfilesData {
  version: 2;
  activeId: string;
  profiles: MachineProfile[];
}

export const DEFAULT_BAUD = 115200;
export const DEFAULT_GRBL_NETWORK_PORT = 23;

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

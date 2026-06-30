import type { MachineDriver } from "./driver";
import { grblDriver } from "./drivers/grblDriver";
import { moonrakerDriver } from "./drivers/moonrakerDriver";
import type { MachineProfile } from "./profile";
import type { MachineFirmware } from "./types";

const DRIVERS: Record<MachineFirmware, MachineDriver> = {
  grbl: grblDriver,
  moonraker: moonrakerDriver,
};

/** Resolve the transport driver for a machine profile. */
export function createMachineDriver(profile: Pick<MachineProfile, "firmware">): MachineDriver {
  return DRIVERS[profile.firmware] ?? grblDriver;
}

export function getMachineDriver(firmware: MachineFirmware): MachineDriver {
  return DRIVERS[firmware];
}

import type { MachineDriver } from "./driver";
import { grblDriver } from "./drivers/grblDriver";
import { moonrakerDriver } from "./drivers/moonrakerDriver";
import type { MachineProfile } from "./profile";
import type { MachineFirmware } from "./types";

/**
 * Register new firmware backends here:
 * 1. Add a variant to `MachineFirmware` in `types.ts`
 * 2. Implement `MachineDriver` in `drivers/<name>Driver.ts`
 * 3. Add the driver to `DRIVERS` below
 * 4. Extend profile fields / migration in `profileStore.ts` if needed
 *
 * Firmware (GRBL, Moonraker) and transport (serial, network) are orthogonal:
 * the same driver may support USB today and Wi‑Fi/TCP in a follow-up transport module.
 */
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

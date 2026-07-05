import type { MachineDriver } from "./driver";
import { createGrblDriver, resolveGrblHandle } from "./drivers/grblDriver";
import { moonrakerDriver } from "./drivers/moonrakerDriver";
import type { MachineProfile } from "./profile";
import type { MachineFirmware } from "./types";

/**
 * Register new firmware backends here:
 * 1. Add a variant to `MachineFirmware` in `types.ts`
 * 2. Implement `MachineDriver` in `drivers/<name>Driver.ts`
 * 3. Add the driver to the switch below
 * 4. Extend profile fields / migration in `profileStore.ts` if needed
 *
 * Firmware (GRBL, Moonraker) and transport (serial, network) are orthogonal:
 * the same driver may support USB today and Wi-Fi/TCP in a follow-up transport module.
 */

export type DriverProfileSlice = Pick<
  MachineProfile,
  "firmware" | "port" | "hostUrl" | "networkPort"
>;

/**
 * Compute the backend connection handle for a given profile configuration.
 * Two profiles pointing at the same physical port/address will share a handle.
 */
export function resolveHandle(profile: DriverProfileSlice): string {
  if (profile.firmware !== "grbl") {
    return profile.hostUrl?.trim() || "";
  }
  if (profile.hostUrl?.trim()) {
    return resolveGrblHandle(profile.hostUrl, profile.networkPort);
  }
  return profile.port || "";
}

/** Resolve the transport driver for a machine profile. */
export function createMachineDriver(profile: DriverProfileSlice): MachineDriver {
  if (profile.firmware === "grbl") {
    const handle = resolveHandle(profile);
    return createGrblDriver(handle);
  }
  return moonrakerDriver;
}

export function getMachineDriver(firmware: MachineFirmware): MachineDriver {
  if (firmware === "grbl") {
    return createGrblDriver("");
  }
  return moonrakerDriver;
}

import type { MachineDriver } from "./driver";
import { createMachineDriver, resolveHandle, type DriverProfileSlice } from "./driverFactory";
import type { MachineProfile } from "./profile";
import type { MachineFirmware } from "./types";

/**
 * Caches one `MachineDriver` per `profileId`. The driver is recreated when:
 * - The profile's firmware changes (GRBL / Moonraker use different transports)
 * - The resolved connection handle changes (different port or host address)
 *
 * Two profiles pointing to the same physical port get independent driver objects
 * but share the same backend `ConnectionSlot` (keyed by handle in Rust).
 */
interface RegistryEntry {
  firmware: MachineFirmware;
  handle: string;
  driver: MachineDriver;
}

const registry = new Map<string, RegistryEntry>();

export function getDriver(
  profile: Pick<MachineProfile, "id" | "firmware" | "port" | "hostUrl" | "networkPort">,
): MachineDriver {
  const handle = resolveHandle(profile as DriverProfileSlice);
  const existing = registry.get(profile.id);
  if (existing && existing.firmware === profile.firmware && existing.handle === handle) {
    return existing.driver;
  }
  const driver = createMachineDriver(profile as DriverProfileSlice);
  registry.set(profile.id, { firmware: profile.firmware, handle, driver });
  return driver;
}

export function resetDriverRegistry(): void {
  registry.clear();
}

/**
 * Laser G-code dialect ids for UI / settings.
 *
 * Firmware-specific command emission lives in the board kernel (wasm).
 * This module only names the target controller for the postprocessor.
 */
import type { MachineFirmware } from "../machine/types";

export type LaserDialectId = "grbl" | "klipper";

export const LASER_DIALECTS: LaserDialectId[] = ["grbl", "klipper"];

/** Default dialect for a machine profile's firmware. */
export function dialectForFirmware(firmware: MachineFirmware): LaserDialectId {
  return firmware === "moonraker" ? "klipper" : "grbl";
}

export function isLaserDialect(value: string): value is LaserDialectId {
  return (LASER_DIALECTS as string[]).includes(value);
}

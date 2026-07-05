/**
 * Laser G-code dialects (postprocessors).
 *
 * The CAM stage produces firmware-agnostic toolpaths; a dialect turns them into
 * the command set a given controller understands. Geometry (G0/G1 X/Y, feeds,
 * mm, absolute) is shared — only laser on/off and power scaling differ.
 *
 * Add a new backend by implementing `LaserDialect` and registering it in
 * `createLaserDialect`.
 */
import type { MachineFirmware } from "../machine/types";

export type LaserDialectId = "grbl" | "klipper";

export const LASER_DIALECTS: LaserDialectId[] = ["grbl", "klipper"];

export interface LaserDialectConfig {
  /** GRBL "laser mode" — M4 scales power with feed during accel/decel. */
  useDynamicPower: boolean;
  /** Controller max spindle/laser value (GRBL `$30`). */
  sMax: number;
}

/**
 * Emits firmware-specific commands. Power is passed normalized to 0..1 and the
 * dialect scales it to its own range (GRBL `$30`, Klipper 0..1 pin value).
 */
export interface LaserDialect {
  id: LaserDialectId;
  /** Commands emitted once, before any motion (laser guaranteed off). */
  programStart(): string[];
  /**
   * Rapid (laser-off) positioning move. `feed` is modal — pass `null` to omit
   * the `F` word when the feed is unchanged from the previous move (shorter
   * lines → higher sustainable line rate over a fixed-baud serial link).
   */
  travel(x: number, y: number, feed: number | null): string;
  /** Turn the beam on at the given normalized power. */
  laserOn(power01: number): string[];
  /**
   * Cutting/engraving move. `feed` and `power01` are modal — pass `null` to omit
   * the corresponding `F` / `S` word when it is unchanged (GRBL power is already
   * set by `laserOn`, so callers normally pass `power01: null` here).
   */
  engrave(x: number, y: number, feed: number | null, power01: number | null): string;
  /** Turn the beam off between chains. */
  laserOff(): string[];
  /** Commands emitted once, at the end of the program (laser off + park). */
  programEnd(parkX: number, parkY: number): string[];
}

/** Klipper output pin assumed to drive the laser (configure in printer.cfg). */
export const KLIPPER_LASER_PIN = "laser";

function fmt(value: number): string {
  return value.toFixed(3);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function grblDialect(cfg: LaserDialectConfig): LaserDialect {
  const mode = cfg.useDynamicPower ? "M4" : "M3";
  const scale = (power01: number): number =>
    clamp(Math.round(power01 * cfg.sMax), 0, cfg.sMax);

  return {
    id: "grbl",
    programStart: () => [`${mode} S0`],
    travel: (x, y, feed) =>
      `G0 X${fmt(x)} Y${fmt(y)}${feed !== null ? ` F${feed}` : ""}`,
    laserOn: (power01) => [`${mode} S${scale(power01)}`],
    engrave: (x, y, feed, power01) =>
      `G1 X${fmt(x)} Y${fmt(y)}${power01 !== null ? ` S${scale(power01)}` : ""}${
        feed !== null ? ` F${feed}` : ""
      }`,
    laserOff: () => [`${mode} S0`],
    programEnd: (parkX, parkY) => ["M5", `G0 X${fmt(parkX)} Y${fmt(parkY)}`],
  };
}

function klipperDialect(): LaserDialect {
  const setPower = (power01: number): string =>
    `SET_PIN PIN=${KLIPPER_LASER_PIN} VALUE=${clamp(power01, 0, 1).toFixed(3)}`;

  return {
    id: "klipper",
    // Klipper has no native laser mode and ignores inline `S` on G1, so power is
    // set once per chain via SET_PIN and moves carry no power word.
    programStart: () => [setPower(0)],
    travel: (x, y, feed) =>
      `G0 X${fmt(x)} Y${fmt(y)}${feed !== null ? ` F${feed}` : ""}`,
    laserOn: (power01) => [setPower(power01)],
    engrave: (x, y, feed, _power01) =>
      `G1 X${fmt(x)} Y${fmt(y)}${feed !== null ? ` F${feed}` : ""}`,
    laserOff: () => [setPower(0)],
    programEnd: (parkX, parkY) => [setPower(0), `G0 X${fmt(parkX)} Y${fmt(parkY)}`],
  };
}

export function createLaserDialect(
  id: LaserDialectId,
  cfg: LaserDialectConfig,
): LaserDialect {
  switch (id) {
    case "klipper":
      return klipperDialect();
    case "grbl":
    default:
      return grblDialect(cfg);
  }
}

/** Default dialect for a machine profile's firmware. */
export function dialectForFirmware(firmware: MachineFirmware): LaserDialectId {
  return firmware === "moonraker" ? "klipper" : "grbl";
}

export function isLaserDialect(value: string): value is LaserDialectId {
  return (LASER_DIALECTS as string[]).includes(value);
}

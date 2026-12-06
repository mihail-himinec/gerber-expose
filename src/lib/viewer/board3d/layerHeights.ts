/** Fixed Z stack for extruded PCB layers (mm). */

export type LayerHeight = { z: number; height: number };

/** Stack sits on the machine bed top (z = 0). */
const BY_TYPE: Record<string, LayerHeight> = {
  copper: { z: 0.0, height: 0.05 },
  "soldermask-fill": { z: 0.05, height: 0.025 },
  soldermask: { z: 0.05, height: 0.025 },
  silkscreen: { z: 0.08, height: 0.02 },
  outline: { z: 0.0, height: 0.03 },
  "board-outline": { z: 0.0, height: 0.03 },
  paste: { z: 0.1, height: 0.015 },
  solderpaste: { z: 0.1, height: 0.015 },
  drill: { z: 0.0, height: 0.06 },
};

const DEFAULT_HEIGHT: LayerHeight = { z: 0.02, height: 0.04 };

export function layerHeightForType(type: string | null): LayerHeight {
  if (!type) {
    return DEFAULT_HEIGHT;
  }
  return BY_TYPE[type] ?? DEFAULT_HEIGHT;
}

/**
 * CAM sits on copper top (z+height = 0.05). Lines use depthTest:false so a
 * hair of clearance is enough — anything taller reads as “floating”.
 */
export const CAM_PATH_Z = 0.052;

/** Burn trail a touch above the path preview. */
export const CAM_BURN_Z = 0.055;

/** Laser head ride height above the bed (mm). */
export const HEAD_CLEARANCE_Z = 10;

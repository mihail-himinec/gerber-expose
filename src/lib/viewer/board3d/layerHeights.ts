import { mmToSourceUnits, type SourceUnits } from "../../gerber/sourceUnits";

/** Fixed Z stack for extruded PCB layers — values below are millimetres. */

export type LayerHeight = { z: number; height: number };

export type LayerSide = "top" | "bottom" | "inner" | "all" | null | undefined;

/** Fallback FR4 thickness when board span is unknown (mm). */
const BOARD_THICKNESS_MM = 0.8;

/** Fallback laser head ride height above copper (mm). */
const HEAD_CLEARANCE_MM = 8;

/** Machine deck slab thickness (mm). */
const DECK_HEIGHT_MM = 1.2;

/** Stack offsets on the top face (mm). */
const TOP_BY_TYPE_MM: Record<string, LayerHeight> = {
  copper: { z: 0.0, height: 0.05 },
  "soldermask-fill": { z: 0.05, height: 0.03 },
  soldermask: { z: 0.05, height: 0.03 },
  // Sit clearly above soldermask (z 0.05 / h 0.03 → top 0.08) to avoid coplanar flicker.
  silkscreen: { z: 0.12, height: 0.04 },
  outline: { z: 0.0, height: 0.04 },
  "board-outline": { z: 0.0, height: 0.04 },
  paste: { z: 0.17, height: 0.02 },
  solderpaste: { z: 0.17, height: 0.02 },
  drill: { z: 0, height: 0 },
};

const DEFAULT_TOP_MM: LayerHeight = { z: 0.02, height: 0.04 };

export type SceneScale = {
  units: SourceUnits;
  /** mm → plot/source units. */
  mm: (valueMm: number) => number;
  /** Longest board side in plot units (0 if unknown). */
  boardSpan: number;
  boardThickness: number;
  /** Z of nozzle/lens above z=0 copper plane. */
  headClearance: number;
  /** Carriage XY size in plot units (scaled to the board). */
  headSize: number;
  deckHeight: number;
  camPathZ: number;
  camBurnZ: number;
};

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

/**
 * Derive thickness / head size from the board footprint so a 30 mm board
 * and a 200 mm board both look proportional in the same scene units.
 */
export function createSceneScale(
  units: SourceUnits = "mm",
  boardSpanPlot = 0,
): SceneScale {
  const mm = (valueMm: number) => mmToSourceUnits(valueMm, units);
  const span = boardSpanPlot > 0 ? boardSpanPlot : mm(80);

  // ~1.2% of span, clamped to a slim visual FR4 range.
  const boardThickness = clamp(span * 0.012, mm(0.35), mm(1.2));
  // Head ~8% of board — readable but not a fridge on a small PCB.
  const headSize = clamp(span * 0.08, mm(8), mm(28));
  // Tip height above copper (body stacks upward from here).
  const headClearance = clamp(span * 0.48, mm(60), mm(168));

  return {
    units,
    mm,
    boardSpan: span,
    boardThickness,
    headClearance,
    headSize,
    deckHeight: mm(DECK_HEIGHT_MM),
    // Above silk/paste stack (silk tops ~0.16 mm) so the red preview doesn't z-fight layers.
    camPathZ: mm(0.24),
    camBurnZ: mm(0.26),
  };
}

function bottomHeight(top: LayerHeight, thickness: number): LayerHeight {
  const z = -thickness - top.z - top.height;
  return { z, height: top.height };
}

export function layerHeightForType(
  type: string | null,
  side: LayerSide | undefined,
  scale: SceneScale,
): LayerHeight {
  const key = type ?? "";
  const raw = TOP_BY_TYPE_MM[key] ?? DEFAULT_TOP_MM;
  const top: LayerHeight =
    key === "drill"
      ? (() => {
          // Overshoot the FR4 slab slightly so drills don't z-fight the green substrate.
          const pad = scale.mm(0.04);
          return {
            z: -scale.boardThickness - pad,
            height: scale.boardThickness + pad * 2,
          };
        })()
      : { z: scale.mm(raw.z), height: scale.mm(raw.height) };

  if (side === "bottom") {
    if (key === "drill" || key === "outline" || key === "board-outline") {
      return top;
    }
    return bottomHeight(top, scale.boardThickness);
  }
  if (side === "inner") {
    return { z: -scale.boardThickness * 0.5, height: top.height };
  }
  return top;
}

/** @deprecated */
export const BOARD_THICKNESS = BOARD_THICKNESS_MM;
export const HEAD_CLEARANCE_Z = HEAD_CLEARANCE_MM;
export const CAM_PATH_Z = 0.24;
export const CAM_BURN_Z = 0.26;

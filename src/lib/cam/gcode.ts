import type { EngraveChain } from "./serpentine";
import { clipperKernel } from "./clipperKernel";
import type { LaserDialectId } from "./laserDialect";

export interface JobOrigin {
  /** Which bbox point maps to the machine zero. Extensible (center, 9-grid) later. */
  anchor: "bottom-left";
  /**
   * `current`: anchor sits at (0,0) — operator jogs the head there and zeroes (GRBL laser).
   * `absolute`: anchor is placed at fixed bed coordinates (homed Klipper/printer).
   */
  mode: "current" | "absolute";
  /** Absolute mode: bed coordinates (mm) for the anchor. Ignored in `current`. */
  placeX: number;
  placeY: number;
}

export const DEFAULT_JOB_ORIGIN: JobOrigin = {
  anchor: "bottom-left",
  mode: "current",
  placeX: 0,
  placeY: 0,
};

export interface ExposureGcodeSettings {
  feedRate: number;
  laserPower: number;
  travelFeed: number;
  useDynamicPower: boolean;
  sMax: number;
  header: string[];
  origin: JobOrigin;
  /** Target controller dialect (postprocessor). */
  dialect: LaserDialectId;
  /**
   * Origin reference bbox (mm) whose bottom-left becomes the work zero.
   * Set to the board outline when present so 0 lands on the physical board
   * corner; falls back to the engrave chain bounds when omitted.
   */
  originBounds?: { minX: number; minY: number; maxX: number; maxY: number } | null;
}

export interface GcodeJob {
  gcode: string;
  lineCount: number;
  segmentCount: number;
  chainCount: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  /**
   * Plot-space mm point that was placed at machine (placeX, placeY) — usually the
   * board outline bottom-left. Lets the viewer map work coordinates back to the board.
   */
  originAnchorMm?: { x: number; y: number; placeX: number; placeY: number };
  /**
   * G-code XY is mirrored about the board center vs Gerber/file space (bottom-side
   * exposure). Preview chains stay unmirrored — `jobMmToDisplay` un-mirrors for the board.
   */
  mirrorX?: boolean;
  /** viewBox (source units) used for `mirrorX`. */
  mirrorViewBox?: [number, number, number, number];
}

const DEFAULT_SETTINGS: ExposureGcodeSettings = {
  feedRate: 3000,
  laserPower: 800,
  travelFeed: 8000,
  useDynamicPower: false,
  sMax: 1000,
  header: ["G21", "G90", "G94"],
  origin: DEFAULT_JOB_ORIGIN,
  dialect: "grbl",
};

const EMPTY_GCODE_JOB: GcodeJob = {
  gcode: "",
  lineCount: 0,
  segmentCount: 0,
  chainCount: 0,
  bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
};

/**
 * Emit G-code from optimized engrave chains — laser toggles once per chain, not per line.
 * Postprocessing runs through the board kernel only; without wasm, returns an empty job.
 */
export function buildExposureGcodeFromChains(
  chains: EngraveChain[],
  settings: Partial<ExposureGcodeSettings> = {},
): GcodeJob {
  const cfg = { ...DEFAULT_SETTINGS, ...settings };
  const origin = { ...DEFAULT_JOB_ORIGIN, ...(settings.origin ?? {}) };
  return exposureGcodeInKernel(chains, cfg, origin) ?? EMPTY_GCODE_JOB;
}

function exposureGcodeInKernel(
  chains: EngraveChain[],
  cfg: ExposureGcodeSettings,
  origin: JobOrigin,
): GcodeJob | null {
  const api = clipperKernel();
  if (!api) {
    return null;
  }

  let verts = 0;
  for (const chain of chains) {
    verts += chain.points.length;
  }
  const coords = new Float64Array(verts * 2);
  const lengths = new Uint32Array(chains.length);
  let cursor = 0;
  for (let i = 0; i < chains.length; i += 1) {
    const points = chains[i].points;
    lengths[i] = points.length;
    for (let k = 0; k < points.length; k += 1) {
      coords[cursor] = points[k][0];
      coords[cursor + 1] = points[k][1];
      cursor += 2;
    }
  }

  const bounds = cfg.originBounds;
  const hasOrigin = Boolean(bounds && Number.isFinite(bounds.minX));
  const out = api.exposureGcode(
    coords,
    lengths,
    cfg.dialect === "klipper" ? 1 : 0,
    cfg.useDynamicPower,
    cfg.sMax,
    cfg.laserPower,
    cfg.feedRate,
    cfg.travelFeed,
    origin.mode === "absolute",
    origin.placeX,
    origin.placeY,
    hasOrigin,
    hasOrigin && bounds ? bounds.minX : 0,
    hasOrigin && bounds ? bounds.minY : 0,
    cfg.header.join("\n"),
    cfg.header.length,
  );
  try {
    return {
      gcode: out.takeGcode(),
      lineCount: out.lineCount,
      segmentCount: out.segmentCount,
      chainCount: out.chainCount,
      bounds: {
        minX: out.minX,
        minY: out.minY,
        maxX: out.maxX,
        maxY: out.maxY,
      },
      originAnchorMm: {
        x: out.anchorX,
        y: out.anchorY,
        placeX: out.placeX,
        placeY: out.placeY,
      },
    };
  } finally {
    out.free();
  }
}

interface FrameGcodeOptions {
  dialect?: LaserDialectId;
  feed?: number;
}

/**
 * Trace the job bounding box with the laser off — used to preview placement.
 * Runs through the board kernel only; without wasm, returns an empty program.
 */
export function buildFrameGcode(
  bounds: GcodeJob["bounds"],
  options: FrameGcodeOptions = {},
): string {
  const api = clipperKernel();
  if (!api) {
    return "";
  }
  const { minX, minY, maxX, maxY } = bounds;
  return api.frameGcode(
    minX,
    minY,
    maxX,
    maxY,
    options.feed ?? 3000,
    options.dialect === "klipper" ? 1 : 0,
  );
}

/** Non-empty, non-comment lines — matches `grbl_stream_gcode` filtering in Rust. */
export function countStreamLines(gcode: string): number {
  let count = 0;
  for (const raw of gcode.split("\n")) {
    const line = raw.trim();
    if (line.length > 0 && !line.startsWith(";")) {
      count += 1;
    }
  }
  return count;
}

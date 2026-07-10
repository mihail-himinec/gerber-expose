import type { EngraveChain } from "./serpentine";
import { createLaserDialect, type LaserDialectId } from "./laserDialect";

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

/** Bottom-left of the engrave bbox over all chains with >= 2 points. */
function computeChainBounds(chains: EngraveChain[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const chain of chains) {
    if (chain.points.length < 2) {
      continue;
    }
    for (const [x, y] of chain.points) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return {
    minX: Number.isFinite(minX) ? minX : 0,
    minY: Number.isFinite(minY) ? minY : 0,
    maxX: Number.isFinite(maxX) ? maxX : 0,
    maxY: Number.isFinite(maxY) ? maxY : 0,
  };
}

/** Emit G-code from optimized engrave chains — laser toggles once per chain, not per line. */
export function buildExposureGcodeFromChains(
  chains: EngraveChain[],
  settings: Partial<ExposureGcodeSettings> = {},
): GcodeJob {
  const cfg = { ...DEFAULT_SETTINGS, ...settings };
  const origin = { ...DEFAULT_JOB_ORIGIN, ...(settings.origin ?? {}) };
  const dialect = createLaserDialect(cfg.dialect, {
    useDynamicPower: cfg.useDynamicPower,
    sMax: cfg.sMax,
  });
  // Power is normalized 0..1 here; the dialect scales it to its own range.
  const power01 = clamp(cfg.sMax > 0 ? cfg.laserPower / cfg.sMax : 0, 0, 1);

  const raw = computeChainBounds(chains);
  // Origin reference: the board outline bbox when supplied (so 0 lands on the
  // physical board corner), otherwise the engrave chain bbox.
  const ref =
    cfg.originBounds && Number.isFinite(cfg.originBounds.minX) ? cfg.originBounds : raw;
  // Translate so the chosen anchor (bottom-left) lands at the target machine point:
  // `current` → (0,0); `absolute` → (placeX, placeY).
  const targetX = origin.mode === "absolute" ? origin.placeX : 0;
  const targetY = origin.mode === "absolute" ? origin.placeY : 0;
  const offsetX = targetX - ref.minX;
  const offsetY = targetY - ref.minY;

  let segmentCount = 0;
  const lines: string[] = [...cfg.header, ...dialect.programStart()];
  // F is modal in GRBL — omit the word when unchanged to shorten lines (~2× on
  // engrave segments) and raise the sustainable line rate at 115200 baud.
  let lastFeed: number | null = null;
  const feedWord = (feed: number): number | null => {
    if (lastFeed === feed) {
      return null;
    }
    lastFeed = feed;
    return feed;
  };

  for (const chain of chains) {
    if (chain.points.length < 2) {
      continue;
    }

    const [sx, sy] = chain.points[0];
    lines.push(dialect.travel(sx + offsetX, sy + offsetY, feedWord(cfg.travelFeed)));
    lines.push(...dialect.laserOn(power01));

    for (let i = 1; i < chain.points.length; i += 1) {
      const [x, y] = chain.points[i];
      segmentCount += 1;
      // Power was set by laserOn; S on every G1 is redundant (and costly on serial).
      lines.push(dialect.engrave(x + offsetX, y + offsetY, feedWord(cfg.feedRate), null));
    }

    lines.push(...dialect.laserOff());
  }

  lines.push(...dialect.programEnd(targetX, targetY));

  return {
    gcode: lines.join("\n"),
    lineCount: lines.length,
    segmentCount,
    chainCount: chains.filter((chain) => chain.points.length >= 2).length,
    bounds: {
      minX: raw.minX + offsetX,
      minY: raw.minY + offsetY,
      maxX: raw.maxX + offsetX,
      maxY: raw.maxY + offsetY,
    },
    originAnchorMm: { x: ref.minX, y: ref.minY, placeX: targetX, placeY: targetY },
  };
}

export interface FrameGcodeOptions {
  dialect?: LaserDialectId;
  feed?: number;
}

/** Trace the job bounding box with the laser off — used to preview placement. */
export function buildFrameGcode(
  bounds: GcodeJob["bounds"],
  options: FrameGcodeOptions = {},
): string {
  const { minX, minY, maxX, maxY } = bounds;
  const feed = options.feed ?? 3000;
  const dialect = createLaserDialect(options.dialect ?? "grbl", {
    useDynamicPower: false,
    sMax: 1000,
  });

  return [
    "G21",
    "G90",
    ...dialect.laserOff(),
    `G0 X${fmt(minX)} Y${fmt(minY)} F${feed}`,
    `G1 X${fmt(maxX)} Y${fmt(minY)} F${feed}`,
    `G1 X${fmt(maxX)} Y${fmt(maxY)} F${feed}`,
    `G1 X${fmt(minX)} Y${fmt(maxY)} F${feed}`,
    `G1 X${fmt(minX)} Y${fmt(minY)} F${feed}`,
    ...dialect.programEnd(minX, minY),
  ].join("\n");
}

function fmt(value: number): string {
  return value.toFixed(3);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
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

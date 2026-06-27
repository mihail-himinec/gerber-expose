import type { EngraveChain } from "./serpentine";

export interface ExposureGcodeSettings {
  feedRate: number;
  laserPower: number;
  travelFeed: number;
  useDynamicPower: boolean;
  sMax: number;
  header: string[];
}

export interface GcodeJob {
  gcode: string;
  lineCount: number;
  segmentCount: number;
  chainCount: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

const DEFAULT_SETTINGS: ExposureGcodeSettings = {
  feedRate: 3000,
  laserPower: 800,
  travelFeed: 8000,
  useDynamicPower: false,
  sMax: 1000,
  header: ["G21", "G90", "G94"],
};

/** Emit G-code from optimized engrave chains — laser toggles once per chain, not per line. */
export function buildExposureGcodeFromChains(
  chains: EngraveChain[],
  settings: Partial<ExposureGcodeSettings> = {},
): GcodeJob {
  const cfg = { ...DEFAULT_SETTINGS, ...settings };
  const power = clamp(Math.round(cfg.laserPower), 0, cfg.sMax);
  const laserOn = cfg.useDynamicPower ? "M4" : "M3";

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let segmentCount = 0;

  const lines: string[] = [...cfg.header, `${laserOn} S0`];

  for (const chain of chains) {
    if (chain.points.length < 2) {
      continue;
    }

    const [sx, sy] = chain.points[0];
    lines.push(`G0 X${fmt(sx)} Y${fmt(sy)} F${cfg.travelFeed}`);
    lines.push(`${laserOn} S${power}`);

    for (let i = 1; i < chain.points.length; i += 1) {
      const [x, y] = chain.points[i];
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
      segmentCount += 1;
      lines.push(`G1 X${fmt(x)} Y${fmt(y)} S${power} F${cfg.feedRate}`);
    }

    for (const [x, y] of chain.points) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }

    lines.push(`${laserOn} S0`);
  }

  lines.push("M5", "G0 X0 Y0");

  return {
    gcode: lines.join("\n"),
    lineCount: lines.length,
    segmentCount,
    chainCount: chains.filter((chain) => chain.points.length >= 2).length,
    bounds: {
      minX: Number.isFinite(minX) ? minX : 0,
      minY: Number.isFinite(minY) ? minY : 0,
      maxX: Number.isFinite(maxX) ? maxX : 0,
      maxY: Number.isFinite(maxY) ? maxY : 0,
    },
  };
}

export function buildFrameGcode(bounds: GcodeJob["bounds"], feed = 3000): string {
  const { minX, minY, maxX, maxY } = bounds;
  return [
    "G21",
    "G90",
    "M5",
    `G0 X${fmt(minX)} Y${fmt(minY)} F${feed}`,
    `G1 X${fmt(maxX)} Y${fmt(minY)} F${feed}`,
    `G1 X${fmt(maxX)} Y${fmt(maxY)} F${feed}`,
    `G1 X${fmt(minX)} Y${fmt(maxY)} F${feed}`,
    `G1 X${fmt(minX)} Y${fmt(minY)} F${feed}`,
    "G0 X0 Y0",
  ].join("\n");
}

function fmt(value: number): string {
  return value.toFixed(3);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

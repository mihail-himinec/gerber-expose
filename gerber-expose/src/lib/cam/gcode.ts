import type { HatchSegment } from "./hatch";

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
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

const DEFAULT_SETTINGS: ExposureGcodeSettings = {
  feedRate: 1500,
  laserPower: 800,
  travelFeed: 6000,
  useDynamicPower: true,
  sMax: 1000,
  header: ["G21", "G90", "G94"],
};

export function buildExposureGcode(
  segments: HatchSegment[],
  settings: Partial<ExposureGcodeSettings> = {},
): GcodeJob {
  const cfg = { ...DEFAULT_SETTINGS, ...settings };
  const power = clamp(Math.round(cfg.laserPower), 0, cfg.sMax);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const lines: string[] = [
    ...cfg.header,
    cfg.useDynamicPower ? "M4 S0" : "M3 S0",
  ];

  for (const segment of segments) {
    minX = Math.min(minX, segment.x1, segment.x2);
    minY = Math.min(minY, segment.y1, segment.y2);
    maxX = Math.max(maxX, segment.x1, segment.x2);
    maxY = Math.max(maxY, segment.y1, segment.y2);

    lines.push(
      `G0 X${fmt(segment.x1)} Y${fmt(segment.y1)} F${cfg.travelFeed}`,
      `${cfg.useDynamicPower ? "M4" : "M3"} S${power}`,
      `G1 X${fmt(segment.x2)} Y${fmt(segment.y2)} S${power} F${cfg.feedRate}`,
      `${cfg.useDynamicPower ? "M4" : "M3"} S0`,
    );
  }

  lines.push("M5", "G0 X0 Y0");

  return {
    gcode: lines.join("\n"),
    lineCount: lines.length,
    segmentCount: segments.length,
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

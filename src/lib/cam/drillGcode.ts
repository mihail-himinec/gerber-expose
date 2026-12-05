import {
  type ExposureGcodeSettings,
  type GcodeJob,
} from "./gcode";
import type { Point } from "./extractGeometry";
import type { DrillHit } from "./drillExtract";
import { isDrillSlot } from "./drillExtract";
import { clipperKernel } from "./clipperKernel";
import type { EngraveChain } from "./serpentine";

interface DrillGcodeSettings extends ExposureGcodeSettings {
  /** Beam on time at each hole center (milliseconds). */
  drillDwellMs: number;
  /** When hole diameter exceeds spot, engrave this circle instead of center dwell. */
  spotDiameterMm: number;
}

const DEFAULT_DRILL: DrillGcodeSettings = {
  feedRate: 3000,
  laserPower: 800,
  travelFeed: 8000,
  useDynamicPower: false,
  sMax: 1000,
  header: ["G21", "G90", "G94"],
  origin: { anchor: "bottom-left", mode: "current", placeX: 0, placeY: 0 },
  dialect: "grbl",
  drillDwellMs: 120,
  spotDiameterMm: 0.1,
};

/** Closed circle polyline for preview / large-hole cutting (mm). */
export function drillHitToCircleChain(hit: DrillHit, segments = 12): EngraveChain {
  const points: Point[] = [];
  const r = Math.max(hit.r, 1e-6);
  for (let i = 0; i <= segments; i += 1) {
    const angle = (i / segments) * Math.PI * 2;
    points.push([hit.x + Math.cos(angle) * r, hit.y + Math.sin(angle) * r]);
  }
  return { points };
}

/** Slot centerline (G85) for preview / routing. */
export function drillHitToSlotChain(hit: DrillHit): EngraveChain {
  if (!isDrillSlot(hit) || hit.x2 == null || hit.y2 == null) {
    return drillHitToCircleChain(hit);
  }
  return {
    points: [
      [hit.x, hit.y],
      [hit.x2, hit.y2],
    ],
    kind: "path",
  };
}

const EMPTY_DRILL_JOB: GcodeJob = {
  gcode: "",
  lineCount: 0,
  segmentCount: 0,
  chainCount: 0,
  bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
};

/**
 * Drill job G-code: rapid to each hit, dwell or small circle when hole > spot.
 * Hits must already be in mm and visit-ordered.
 * Postprocessing runs through the board kernel only; without wasm, returns an empty job.
 */
export function buildDrillGcodeFromHits(
  hits: DrillHit[],
  settings: Partial<DrillGcodeSettings> = {},
): GcodeJob {
  return laserDrillGcodeInKernel(hits, settings) ?? EMPTY_DRILL_JOB;
}

function laserDrillGcodeInKernel(
  hits: DrillHit[],
  settings: Partial<DrillGcodeSettings>,
): GcodeJob | null {
  const api = clipperKernel();
  if (!api) {
    return null;
  }
  const cfg = { ...DEFAULT_DRILL, ...settings };
  const origin = { ...DEFAULT_DRILL.origin, ...(settings.origin ?? {}) };
  const bounds = cfg.originBounds;
  const hasOrigin = Boolean(bounds && Number.isFinite(bounds.minX));
  const packed = new Float64Array(hits.length * 5);
  const present = new Uint8Array(hits.length);
  for (let i = 0; i < hits.length; i += 1) {
    const hit = hits[i];
    const hasEnd = hit.x2 != null && hit.y2 != null;
    packed[i * 5] = hit.x;
    packed[i * 5 + 1] = hit.y;
    packed[i * 5 + 2] = hit.r;
    packed[i * 5 + 3] = hasEnd ? (hit.x2 as number) : 0;
    packed[i * 5 + 4] = hasEnd ? (hit.y2 as number) : 0;
    present[i] = hasEnd ? 1 : 0;
  }
  const out = api.laserDrillGcode(
    packed,
    present,
    cfg.dialect === "klipper" ? 1 : 0,
    cfg.useDynamicPower,
    cfg.sMax,
    cfg.laserPower,
    cfg.feedRate,
    cfg.travelFeed,
    cfg.drillDwellMs,
    cfg.spotDiameterMm,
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
      bounds: { minX: out.minX, minY: out.minY, maxX: out.maxX, maxY: out.maxY },
      originAnchorMm: { x: out.anchorX, y: out.anchorY, placeX: out.placeX, placeY: out.placeY },
    };
  } finally {
    out.free();
  }
}

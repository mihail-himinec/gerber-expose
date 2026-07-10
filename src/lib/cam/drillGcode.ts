import {
  type ExposureGcodeSettings,
  type GcodeJob,
} from "./gcode";
import type { Point } from "./extractGeometry";
import type { DrillHit } from "./drillExtract";
import { isDrillSlot } from "./drillExtract";
import { createLaserDialect } from "./laserDialect";
import type { EngraveChain } from "./serpentine";

export interface DrillGcodeSettings extends ExposureGcodeSettings {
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

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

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

function hitBounds(hit: DrillHit): { minX: number; minY: number; maxX: number; maxY: number } {
  if (isDrillSlot(hit) && hit.x2 != null && hit.y2 != null) {
    return {
      minX: Math.min(hit.x, hit.x2) - hit.r,
      minY: Math.min(hit.y, hit.y2) - hit.r,
      maxX: Math.max(hit.x, hit.x2) + hit.r,
      maxY: Math.max(hit.y, hit.y2) + hit.r,
    };
  }
  return {
    minX: hit.x - hit.r,
    minY: hit.y - hit.r,
    maxX: hit.x + hit.r,
    maxY: hit.y + hit.r,
  };
}

/**
 * Drill job G-code: rapid to each hit, dwell or small circle when hole > spot.
 * Hits must already be in mm and visit-ordered.
 */
export function buildDrillGcodeFromHits(
  hits: DrillHit[],
  settings: Partial<DrillGcodeSettings> = {},
): GcodeJob {
  const cfg = { ...DEFAULT_DRILL, ...settings };
  const origin = { ...DEFAULT_DRILL.origin, ...(settings.origin ?? {}) };
  const dialect = createLaserDialect(cfg.dialect, {
    useDynamicPower: cfg.useDynamicPower,
    sMax: cfg.sMax,
  });
  const power01 = clamp(cfg.sMax > 0 ? cfg.laserPower / cfg.sMax : 0, 0, 1);
  const dwellSec = Math.max(0.001, cfg.drillDwellMs / 1000);
  const spotRadius = Math.max(cfg.spotDiameterMm / 2, 0.001);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const hit of hits) {
    const b = hitBounds(hit);
    minX = Math.min(minX, b.minX);
    minY = Math.min(minY, b.minY);
    maxX = Math.max(maxX, b.maxX);
    maxY = Math.max(maxY, b.maxY);
  }
  if (!Number.isFinite(minX)) {
    minX = minY = maxX = maxY = 0;
  }

  const ref =
    cfg.originBounds && Number.isFinite(cfg.originBounds.minX) ? cfg.originBounds : {
      minX,
      minY,
      maxX,
      maxY,
    };
  const targetX = origin.mode === "absolute" ? origin.placeX : 0;
  const targetY = origin.mode === "absolute" ? origin.placeY : 0;
  const offsetX = targetX - ref.minX;
  const offsetY = targetY - ref.minY;

  const lines: string[] = [...cfg.header, ...dialect.programStart()];
  let segmentCount = 0;
  let lastFeed: number | null = null;
  const feedWord = (feed: number): number | null => {
    if (lastFeed === feed) {
      return null;
    }
    lastFeed = feed;
    return feed;
  };

  for (const hit of hits) {
    if (isDrillSlot(hit) && hit.x2 != null && hit.y2 != null) {
      const x1 = hit.x + offsetX;
      const y1 = hit.y + offsetY;
      const x2 = hit.x2 + offsetX;
      const y2 = hit.y2 + offsetY;
      lines.push(dialect.travel(x1, y1, feedWord(cfg.travelFeed)));
      lines.push(...dialect.laserOn(power01));
      segmentCount += 1;
      lines.push(dialect.engrave(x2, y2, feedWord(cfg.feedRate), null));
      lines.push(...dialect.laserOff());
      continue;
    }

    const x = hit.x + offsetX;
    const y = hit.y + offsetY;
    lines.push(dialect.travel(x, y, feedWord(cfg.travelFeed)));

    if (hit.r * 2 > spotRadius * 2.2) {
      lines.push(...dialect.laserOn(power01));
      const steps = Math.max(8, Math.ceil((hit.r * 2) / spotRadius));
      for (let i = 1; i <= steps; i += 1) {
        const angle = (i / steps) * Math.PI * 2;
        const px = x + Math.cos(angle) * hit.r;
        const py = y + Math.sin(angle) * hit.r;
        segmentCount += 1;
        lines.push(dialect.engrave(px, py, feedWord(cfg.feedRate), null));
      }
      lines.push(...dialect.laserOff());
      continue;
    }

    lines.push(...dialect.laserOn(power01));
    lines.push(`G4 P${dwellSec.toFixed(3)}`);
    lines.push(...dialect.laserOff());
  }

  lines.push(...dialect.programEnd(targetX, targetY));

  return {
    gcode: lines.join("\n"),
    lineCount: lines.length,
    segmentCount,
    chainCount: hits.length,
    bounds: {
      minX: minX + offsetX,
      minY: minY + offsetY,
      maxX: maxX + offsetX,
      maxY: maxY + offsetY,
    },
    originAnchorMm: { x: ref.minX, y: ref.minY, placeX: targetX, placeY: targetY },
  };
}

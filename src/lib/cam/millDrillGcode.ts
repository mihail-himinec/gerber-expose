import type { DrillHit } from "./drillExtract";
import { isDrillSlot } from "./drillExtract";
import type { ExposureGcodeSettings, GcodeJob, JobOrigin } from "./gcode";

/** Spindle + Z peck-drill parameters for a mill/router profile. */
export interface MillDrillSettings {
  /** Safe travel height above the stock (mm, positive). */
  safeZMm: number;
  /** Final hole depth (mm, positive — emitted as negative Z). */
  cutDepthMm: number;
  /** Peck increment per plunge (mm). 0 or >= depth → single plunge. */
  peckDepthMm: number;
  /** Plunge feed while cutting into the board (mm/min). */
  plungeFeedMm: number;
  /** Drill/end-mill diameter (mm). Holes wider than this are circle-milled to size. */
  toolDiameterMm: number;
  /** Spindle speed (RPM) — emitted as `M3 S<rpm>`. */
  spindleRpm: number;
  /** Which bbox point maps to machine zero. */
  origin: JobOrigin;
  /** Origin reference bbox (mm); falls back to hit bounds. */
  originBounds?: { minX: number; minY: number; maxX: number; maxY: number } | null;
}

export const DEFAULT_MILL_DRILL: MillDrillSettings = {
  safeZMm: 2,
  cutDepthMm: 1.8,
  peckDepthMm: 0.6,
  plungeFeedMm: 120,
  toolDiameterMm: 0.8,
  spindleRpm: 12000,
  origin: { anchor: "bottom-left", mode: "current", placeX: 0, placeY: 0 },
  originBounds: null,
};

/** Pick a finite value or fall back — spreading `undefined` would clobber defaults. */
function num(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function fmt(value: number): string {
  return value.toFixed(3);
}

/** Peck-drill Z moves for one hole, starting and ending at safe Z. */
function peckCycle(
  safeZ: number,
  depth: number,
  peck: number,
  plungeFeed: number,
): string[] {
  const lines: string[] = [];
  const step = peck > 0 && peck < depth ? peck : depth;
  let cut = 0;

  while (cut < depth - 1e-6) {
    const next = Math.min(cut + step, depth);
    // Rapid down to just above the last cut depth, then feed through the new pass.
    if (cut > 0) {
      lines.push(`G0 Z${fmt(-cut + 0.2)}`);
    }
    lines.push(`G1 Z${fmt(-next)} F${plungeFeed}`);
    lines.push(`G0 Z${fmt(safeZ)}`);
    cut = next;
  }

  return lines;
}

const CIRCLE_SEGMENTS = 48;

/**
 * Helical circle-mill for a hole wider than the tool: ramp down in Z along a
 * circle of radius `pathR`, then a flat finishing pass. Starts/ends at safe Z.
 * Linear segments only — no G2/G3 arc-plane assumptions across firmwares.
 */
function helicalHole(
  cx: number,
  cy: number,
  pathR: number,
  safeZ: number,
  depth: number,
  peck: number,
  plungeFeed: number,
): string[] {
  const lines: string[] = [];
  const startX = cx + pathR;

  lines.push(`G0 X${fmt(startX)} Y${fmt(cy)}`);
  lines.push(`G0 Z0.200`);

  const step = peck > 0 && peck < depth ? peck : depth;
  const turns = Math.max(1, Math.ceil(depth / step));
  const totalSteps = turns * CIRCLE_SEGMENTS;

  for (let i = 1; i <= totalSteps; i += 1) {
    const angle = ((i % CIRCLE_SEGMENTS) / CIRCLE_SEGMENTS) * Math.PI * 2;
    const z = -depth * (i / totalSteps);
    const x = cx + Math.cos(angle) * pathR;
    const y = cy + Math.sin(angle) * pathR;
    lines.push(`G1 X${fmt(x)} Y${fmt(y)} Z${fmt(z)} F${plungeFeed}`);
  }

  // Flat finishing lap at full depth to clean the wall.
  for (let i = 1; i <= CIRCLE_SEGMENTS; i += 1) {
    const angle = (i / CIRCLE_SEGMENTS) * Math.PI * 2;
    const x = cx + Math.cos(angle) * pathR;
    const y = cy + Math.sin(angle) * pathR;
    lines.push(`G1 X${fmt(x)} Y${fmt(y)} F${plungeFeed}`);
  }

  lines.push(`G0 Z${fmt(safeZ)}`);
  return lines;
}

/** Slot (G85): pecked Z passes along the centerline. */
function slotMill(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  safeZ: number,
  depth: number,
  peck: number,
  plungeFeed: number,
): string[] {
  const lines: string[] = [];
  const step = peck > 0 && peck < depth ? peck : depth;
  let cut = 0;

  lines.push(`G0 X${fmt(x1)} Y${fmt(y1)}`);
  while (cut < depth - 1e-6) {
    const next = Math.min(cut + step, depth);
    if (cut > 0) {
      lines.push(`G0 Z${fmt(-cut + 0.2)}`);
      lines.push(`G0 X${fmt(x1)} Y${fmt(y1)}`);
    }
    lines.push(`G1 Z${fmt(-next)} F${plungeFeed}`);
    lines.push(`G1 X${fmt(x2)} Y${fmt(y2)} F${plungeFeed}`);
    lines.push(`G0 Z${fmt(safeZ)}`);
    cut = next;
  }
  return lines;
}

/**
 * Mill/router drill job: spindle on, then per hole either a straight peck plunge
 * (hole ≤ tool) or a helical circle-mill (hole > tool). Rapids at safe height.
 * Hits must already be in mm and visit-ordered. Firmware-agnostic GRBL motion.
 */
export function buildMillDrillGcodeFromHits(
  hits: DrillHit[],
  settings: Partial<MillDrillSettings> & Partial<Pick<ExposureGcodeSettings, "header">> = {},
): GcodeJob {
  const origin = { ...DEFAULT_MILL_DRILL.origin, ...(settings.origin ?? {}) };
  const header = settings.header ?? ["G21", "G90", "G94"];
  const safeZ = Math.max(num(settings.safeZMm, DEFAULT_MILL_DRILL.safeZMm), 0.2);
  const depth = Math.max(num(settings.cutDepthMm, DEFAULT_MILL_DRILL.cutDepthMm), 0.05);
  const peck = num(settings.peckDepthMm, DEFAULT_MILL_DRILL.peckDepthMm);
  const plungeFeed = Math.round(num(settings.plungeFeedMm, DEFAULT_MILL_DRILL.plungeFeedMm));
  const toolR = Math.max(num(settings.toolDiameterMm, DEFAULT_MILL_DRILL.toolDiameterMm) / 2, 0.01);
  const spindleRpm = Math.round(num(settings.spindleRpm, DEFAULT_MILL_DRILL.spindleRpm));
  const originBounds = settings.originBounds ?? DEFAULT_MILL_DRILL.originBounds;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const hit of hits) {
    if (isDrillSlot(hit) && hit.x2 != null && hit.y2 != null) {
      minX = Math.min(minX, hit.x - hit.r, hit.x2 - hit.r);
      minY = Math.min(minY, hit.y - hit.r, hit.y2 - hit.r);
      maxX = Math.max(maxX, hit.x + hit.r, hit.x2 + hit.r);
      maxY = Math.max(maxY, hit.y + hit.r, hit.y2 + hit.r);
    } else {
      minX = Math.min(minX, hit.x - hit.r);
      minY = Math.min(minY, hit.y - hit.r);
      maxX = Math.max(maxX, hit.x + hit.r);
      maxY = Math.max(maxY, hit.y + hit.r);
    }
  }
  if (!Number.isFinite(minX)) {
    minX = minY = maxX = maxY = 0;
  }

  const ref =
    originBounds && Number.isFinite(originBounds.minX)
      ? originBounds
      : { minX, minY, maxX, maxY };
  const targetX = origin.mode === "absolute" ? origin.placeX : 0;
  const targetY = origin.mode === "absolute" ? origin.placeY : 0;
  const offsetX = targetX - ref.minX;
  const offsetY = targetY - ref.minY;

  const lines: string[] = [
    ...header,
    `M3 S${spindleRpm}`,
    `G0 Z${fmt(safeZ)}`,
  ];

  for (const hit of hits) {
    if (isDrillSlot(hit) && hit.x2 != null && hit.y2 != null) {
      lines.push(
        ...slotMill(
          hit.x + offsetX,
          hit.y + offsetY,
          hit.x2 + offsetX,
          hit.y2 + offsetY,
          safeZ,
          depth,
          peck,
          plungeFeed,
        ),
      );
      continue;
    }

    const x = hit.x + offsetX;
    const y = hit.y + offsetY;
    // Hole fits the bit → straight peck drill. Wider → helical circle-mill to size.
    if (hit.r <= toolR + 1e-3) {
      lines.push(`G0 X${fmt(x)} Y${fmt(y)}`);
      lines.push(...peckCycle(safeZ, depth, peck, plungeFeed));
    } else {
      lines.push(...helicalHole(x, y, hit.r - toolR, safeZ, depth, peck, plungeFeed));
    }
  }

  lines.push("M5");
  lines.push(`G0 Z${fmt(safeZ)}`);
  lines.push(`G0 X${fmt(targetX)} Y${fmt(targetY)}`);

  return {
    gcode: lines.join("\n"),
    lineCount: lines.length,
    segmentCount: hits.length,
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

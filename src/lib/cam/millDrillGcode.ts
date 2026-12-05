import type { DrillHit } from "./drillExtract";
import type { ExposureGcodeSettings, GcodeJob, JobOrigin } from "./gcode";
import { clipperKernel } from "./clipperKernel";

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

const EMPTY_MILL_DRILL_JOB: GcodeJob = {
  gcode: "",
  lineCount: 0,
  segmentCount: 0,
  chainCount: 0,
  bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
};

/**
 * Mill/router drill job: spindle on, then per hole either a straight peck plunge
 * (hole ≤ tool) or a helical circle-mill (hole > tool). Rapids at safe height.
 * Hits must already be in mm and visit-ordered. Firmware-agnostic GRBL motion.
 * Postprocessing runs through the board kernel only; without wasm, returns an empty job.
 */
export function buildMillDrillGcodeFromHits(
  hits: DrillHit[],
  settings: Partial<MillDrillSettings> & Partial<Pick<ExposureGcodeSettings, "header">> = {},
): GcodeJob {
  return millDrillGcodeInKernel(hits, settings) ?? EMPTY_MILL_DRILL_JOB;
}

function millDrillGcodeInKernel(
  hits: DrillHit[],
  settings: Partial<MillDrillSettings> & Partial<Pick<ExposureGcodeSettings, "header">>,
): GcodeJob | null {
  const api = clipperKernel();
  if (!api) {
    return null;
  }
  const origin = { ...DEFAULT_MILL_DRILL.origin, ...(settings.origin ?? {}) };
  const header = settings.header ?? ["G21", "G90", "G94"];
  const bounds = settings.originBounds ?? DEFAULT_MILL_DRILL.originBounds;
  const hasOrigin = Boolean(bounds && Number.isFinite(bounds.minX));
  const packed = new Float64Array(hits.length * 5);
  const present = new Uint8Array(hits.length);
  for (let i = 0; i < hits.length; i += 1) {
    const hit = hits[i];
    const hasEnd = hit.x2 != null && hit.y2 != null;
    packed[i * 5] = hit.x;
    packed[i * 5 + 1] = hit.y;
    packed[i * 5 + 2] = hit.r;
    packed[i * 5 + 3] = hasEnd ? hit.x2! : 0;
    packed[i * 5 + 4] = hasEnd ? hit.y2! : 0;
    present[i] = hasEnd ? 1 : 0;
  }
  const out = api.millDrillGcode(
    packed,
    present,
    num(settings.safeZMm, DEFAULT_MILL_DRILL.safeZMm),
    num(settings.cutDepthMm, DEFAULT_MILL_DRILL.cutDepthMm),
    num(settings.peckDepthMm, DEFAULT_MILL_DRILL.peckDepthMm),
    num(settings.plungeFeedMm, DEFAULT_MILL_DRILL.plungeFeedMm),
    num(settings.toolDiameterMm, DEFAULT_MILL_DRILL.toolDiameterMm),
    num(settings.spindleRpm, DEFAULT_MILL_DRILL.spindleRpm),
    origin.mode === "absolute",
    origin.placeX,
    origin.placeY,
    hasOrigin,
    hasOrigin && bounds ? bounds.minX : 0,
    hasOrigin && bounds ? bounds.minY : 0,
    header.join("\n"),
    header.length,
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

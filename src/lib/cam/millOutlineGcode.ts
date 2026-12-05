import type { EngraveChain } from "./serpentine";
import type { ExposureGcodeSettings, GcodeJob } from "./gcode";
import { clipperKernel } from "./clipperKernel";
import { DEFAULT_MILL_DRILL, type MillDrillSettings } from "./millDrillGcode";

function num(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

const EMPTY_MILL_OUTLINE_JOB: GcodeJob = {
  gcode: "",
  lineCount: 0,
  segmentCount: 0,
  chainCount: 0,
  bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
};

/**
 * Mill/router outline cut: spindle on, pecked Z passes, follow tool-center paths at
 * cut feed. Chains must already be in mm (plot space, Y not flipped).
 * Postprocessing runs through the board kernel only; without wasm, returns an empty job.
 */
export function buildMillOutlineGcodeFromChains(
  chains: EngraveChain[],
  settings: Partial<MillDrillSettings> &
    Partial<Pick<ExposureGcodeSettings, "header" | "feedRate">> = {},
): GcodeJob {
  return millOutlineGcodeInKernel(chains, settings) ?? EMPTY_MILL_OUTLINE_JOB;
}

function millOutlineGcodeInKernel(
  chains: EngraveChain[],
  settings: Partial<MillDrillSettings> &
    Partial<Pick<ExposureGcodeSettings, "header" | "feedRate">>,
): GcodeJob | null {
  const api = clipperKernel();
  if (!api) {
    return null;
  }
  const origin = { ...DEFAULT_MILL_DRILL.origin, ...(settings.origin ?? {}) };
  const header = settings.header ?? ["G21", "G90", "G94"];
  const bounds = settings.originBounds ?? DEFAULT_MILL_DRILL.originBounds;
  const hasOrigin = Boolean(bounds && Number.isFinite(bounds.minX));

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

  const out = api.millOutlineGcode(
    coords,
    lengths,
    num(settings.safeZMm, DEFAULT_MILL_DRILL.safeZMm),
    num(settings.cutDepthMm, DEFAULT_MILL_DRILL.cutDepthMm),
    num(settings.peckDepthMm, DEFAULT_MILL_DRILL.peckDepthMm),
    num(settings.plungeFeedMm, DEFAULT_MILL_DRILL.plungeFeedMm),
    num(settings.feedRate, 1200),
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

import type { EngraveChain } from "./serpentine";
import type { ExposureGcodeSettings, GcodeJob } from "./gcode";
import { DEFAULT_MILL_DRILL, type MillDrillSettings } from "./millDrillGcode";

function num(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function fmt(value: number): string {
  return value.toFixed(3);
}

function zPassDepths(depth: number, peck: number): number[] {
  const step = peck > 0 && peck < depth ? peck : depth;
  const depths: number[] = [];
  let cut = 0;
  while (cut < depth - 1e-6) {
    cut = Math.min(cut + step, depth);
    depths.push(cut);
  }
  return depths;
}

/**
 * Mill/router outline cut: spindle on, pecked Z passes, follow tool-center paths at
 * cut feed. Chains must already be in mm (plot space, Y not flipped).
 */
export function buildMillOutlineGcodeFromChains(
  chains: EngraveChain[],
  settings: Partial<MillDrillSettings> &
    Partial<Pick<ExposureGcodeSettings, "header" | "feedRate">> = {},
): GcodeJob {
  const origin = { ...DEFAULT_MILL_DRILL.origin, ...(settings.origin ?? {}) };
  const header = settings.header ?? ["G21", "G90", "G94"];
  const safeZ = Math.max(num(settings.safeZMm, DEFAULT_MILL_DRILL.safeZMm), 0.2);
  const depth = Math.max(num(settings.cutDepthMm, DEFAULT_MILL_DRILL.cutDepthMm), 0.05);
  const peck = num(settings.peckDepthMm, DEFAULT_MILL_DRILL.peckDepthMm);
  const plungeFeed = Math.round(num(settings.plungeFeedMm, DEFAULT_MILL_DRILL.plungeFeedMm));
  const cutFeed = Math.round(num(settings.feedRate, 1200));
  const spindleRpm = Math.round(num(settings.spindleRpm, DEFAULT_MILL_DRILL.spindleRpm));
  const originBounds = settings.originBounds ?? DEFAULT_MILL_DRILL.originBounds;

  const activeChains = chains.filter((chain) => chain.points.length >= 2);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let segmentCount = 0;

  for (const chain of activeChains) {
    for (const [x, y] of chain.points) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
    segmentCount += Math.max(0, chain.points.length - 1);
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

  // Outside contour: tool center sits past the board edge. In `current` mode park the
  // toolpath bbox at the target so soft-limits stay non-negative; the board corner is
  // then inset by ~tool radius. Absolute mode still pins the artwork corner to placeXY.
  const pinToolpath = origin.mode === "current";
  const anchorX = pinToolpath ? minX : ref.minX;
  const anchorY = pinToolpath ? minY : ref.minY;
  const offsetX = targetX - anchorX;
  const offsetY = targetY - anchorY;
  const boardPlaceX = ref.minX + offsetX;
  const boardPlaceY = ref.minY + offsetY;

  const lines: string[] = [
    ...header,
    `M3 S${spindleRpm}`,
    `G0 Z${fmt(safeZ)}`,
  ];

  for (const zCut of zPassDepths(depth, peck)) {
    for (const chain of activeChains) {
      const [sx, sy] = chain.points[0];
      lines.push(`G0 X${fmt(sx + offsetX)} Y${fmt(sy + offsetY)}`);
      lines.push(`G1 Z${fmt(-zCut)} F${plungeFeed}`);
      for (let i = 1; i < chain.points.length; i += 1) {
        const [x, y] = chain.points[i];
        lines.push(`G1 X${fmt(x + offsetX)} Y${fmt(y + offsetY)} F${cutFeed}`);
      }
      lines.push(`G0 Z${fmt(safeZ)}`);
    }
  }

  lines.push("M5");
  lines.push(`G0 Z${fmt(safeZ)}`);
  lines.push(`G0 X${fmt(targetX)} Y${fmt(targetY)}`);

  return {
    gcode: lines.join("\n"),
    lineCount: lines.length,
    segmentCount,
    chainCount: activeChains.length,
    bounds: {
      minX: minX + offsetX,
      minY: minY + offsetY,
      maxX: maxX + offsetX,
      maxY: maxY + offsetY,
    },
    originAnchorMm: {
      x: ref.minX,
      y: ref.minY,
      placeX: boardPlaceX,
      placeY: boardPlaceY,
    },
  };
}

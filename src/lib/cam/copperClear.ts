import type { ImageTree } from "@tracespace/plotter";

import { orderComponentGroupsNearestNeighbor } from "./chainOrdering";
import {
  differencePolygons,
  offsetPolygons,
  unionPolygons,
  unionPolygonsEvenOdd,
} from "./clipperGeom";
import { countElementsByKind, extractExposureElements } from "./exposureElements";
import type { ExposureFillResult } from "./exposureFill";
import { buildHatchFromFillRegions } from "./exposureFillHatch";
import type { Point } from "./extractGeometry";
import type { ExposureCamParams } from "./exposurePitch";
import type { RenderFillRegion } from "./extractRenderGeometry";
import type { EngraveChain } from "./serpentine";
import type { FlattenedLayer } from "../layer";

/**
 * True copper area as polygons-with-holes. Each island is resolved with its own
 * fill rule first (even-odd islands keep their interior voids — the bowls of
 * "o"/"e", digit centers, annular rings), then all islands are merged. The holes
 * survive into the negative so copper-free interiors get ablated in clear mode.
 */
export function copperFootprint(flattened: FlattenedLayer): Point[][] {
  const islandPolys: Point[][] = [];
  for (const island of flattened.islands) {
    const contours = island.contours.filter((contour) => contour.length >= 3);
    if (contours.length === 0) {
      continue;
    }
    const resolved = island.evenOdd
      ? unionPolygonsEvenOdd(contours)
      : unionPolygons(contours);
    islandPolys.push(...resolved);
  }
  if (islandPolys.length === 0) {
    return [];
  }
  return unionPolygons(islandPolys);
}

/** Axis-aligned board rectangle from copper bounds, expanded by a border (source units). */
export function boardRectFromBounds(
  bounds: FlattenedLayer["bounds"],
  border: number,
): Point[] {
  const minX = bounds.minX - border;
  const minY = bounds.minY - border;
  const maxX = bounds.maxX + border;
  const maxY = bounds.maxY + border;
  return [
    [minX, minY],
    [maxX, minY],
    [maxX, maxY],
    [minX, maxY],
  ];
}

function emptyCounts(): Record<"trace" | "pad" | "pour", number> {
  return { trace: 0, pad: 0, pour: 0 };
}

/** Negative copper-clear: hatch the area between the board outline and the copper. */
export function buildClearFill(
  flattened: FlattenedLayer,
  plotTree: ImageTree,
  params: ExposureCamParams,
  options: { margin?: number; border?: number; boardOutline?: Point[][] | null } = {},
): ExposureFillResult {
  const margin = options.margin ?? 0;
  const border = options.border ?? 0;
  const copper = copperFootprint(flattened);
  const board =
    options.boardOutline && options.boardOutline.length > 0
      ? options.boardOutline
      : [boardRectFromBounds(flattened.bounds, border)];

  const negative = differencePolygons(board, copper);
  if (negative.length === 0) {
    return {
      segments: [],
      chains: [],
      travelSegments: [],
      concentricRegions: 0,
      serpentineRegions: 0,
      gapFillRegions: 0,
      traceRegions: 0,
      regionCount: 0,
      ringCount: 0,
      elementCounts: emptyCounts(),
    };
  }

  // One even-odd compound region — outers + copper holes hatched as the negative.
  const regions: RenderFillRegion[] = [
    { contours: negative, evenOdd: true, strokeFootprint: false },
  ];
  const result = buildHatchFromFillRegions(regions, plotTree, params, { margin });
  return {
    ...result,
    elementCounts: countElementsByKind(extractExposureElements(plotTree, params.rowStep)),
  };
}

function closeRing(ring: Point[]): Point[] {
  if (ring.length < 2) {
    return ring;
  }
  const [fx, fy] = ring[0];
  const [lx, ly] = ring[ring.length - 1];
  if (Math.hypot(fx - lx, fy - ly) > 1e-6) {
    return [...ring, [fx, fy]];
  }
  return ring;
}

/**
 * Isolation routing: concentric outward offsets of the copper outline. The first
 * pass sits one spot-radius outside the copper edge so the laser kerf starts at
 * the boundary; further passes widen the cleared channel.
 */
export function buildIsolationFill(
  flattened: FlattenedLayer,
  plotTree: ImageTree,
  params: ExposureCamParams,
  passes: number,
): ExposureFillResult {
  const copper = copperFootprint(flattened);
  const passCount = Math.max(1, Math.round(passes));
  const groups: EngraveChain[][] = [];

  for (let i = 0; i < passCount; i += 1) {
    const delta = params.spotRadius + i * params.rowStep;
    const rings = offsetPolygons(copper, delta);
    for (const ring of rings) {
      if (ring.length < 3) {
        continue;
      }
      groups.push([{ points: closeRing(ring) as [number, number][], kind: "trace" }]);
    }
  }

  if (groups.length === 0) {
    return {
      segments: [],
      chains: [],
      travelSegments: [],
      concentricRegions: 0,
      serpentineRegions: 0,
      gapFillRegions: 0,
      traceRegions: 0,
      regionCount: 0,
      ringCount: 0,
      elementCounts: emptyCounts(),
    };
  }

  const { chains, travelSegments } = orderComponentGroupsNearestNeighbor(groups);
  return {
    segments: [],
    chains,
    travelSegments,
    concentricRegions: 0,
    serpentineRegions: 0,
    gapFillRegions: 0,
    traceRegions: groups.length,
    regionCount: groups.length,
    ringCount: groups.length,
    elementCounts: countElementsByKind(extractExposureElements(plotTree, params.rowStep)),
  };
}

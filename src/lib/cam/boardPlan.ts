import { clipperKernel } from "./clipperKernel";
import type { Point } from "./extractGeometry";
import type { RenderFillRegion } from "./fillRegion";
import type { ExposureCamParams } from "./exposurePitch";
import type { HatchSegment } from "./hatch";
import type { EngraveChain } from "./serpentine";

/** Preview mesh in the same coordinate space as the engrave chains. */
export interface CamMesh {
  /** Open scanlines, four numbers each: x1, y1, x2, y2. */
  segments: Float64Array;
  /** Closed boundary rings, interleaved x, y. */
  ringCoords: Float64Array;
  ringLengths: Uint32Array;
}

interface BoardHatchPlan {
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
  mesh: CamMesh;
  serpentineRegions: number;
  traceRegions: number;
  ringCount: number;
  regionCount: number;
}

function packChains(
  chains: Point[][],
  minLen: number,
): { coords: Float64Array; lengths: Uint32Array } {
  let verts = 0;
  let count = 0;
  for (const contour of chains) {
    if (contour.length >= minLen) {
      count += 1;
      verts += contour.length;
    }
  }
  const coords = new Float64Array(verts * 2);
  const lengths = new Uint32Array(count);
  let cursor = 0;
  let index = 0;
  for (const contour of chains) {
    if (contour.length < minLen) {
      continue;
    }
    lengths[index] = contour.length;
    index += 1;
    for (let i = 0; i < contour.length; i += 1) {
      coords[cursor] = contour[i][0];
      coords[cursor + 1] = contour[i][1];
      cursor += 2;
    }
  }
  return { coords, lengths };
}

function packContours(contours: Point[][]): { coords: Float64Array; lengths: Uint32Array } {
  return packChains(contours, 3);
}

function unpackContours(coords: Float64Array, lengths: Uint32Array): Point[][] {
  const contours: Point[][] = [];
  let cursor = 0;
  for (let i = 0; i < lengths.length; i += 1) {
    const count = lengths[i];
    const points: Point[] = new Array(count);
    for (let k = 0; k < count; k += 1) {
      points[k] = [coords[cursor], coords[cursor + 1]];
      cursor += 2;
    }
    contours.push(points);
  }
  return contours;
}

interface FootprintIsland {
  contours: Point[][];
  evenOdd: boolean;
}

/**
 * Resolve every island with its own fill rule in one kernel call.
 * A single NonZero contour is a scale round-trip; even-odd always unions.
 * Returns null when the kernel is not loaded.
 */
export function resolveFootprint(islands: FootprintIsland[]): Point[][] | null {
  const api = clipperKernel();
  if (!api) {
    return null;
  }

  const contours: Point[][] = [];
  const counts: number[] = [];
  const evenOdd = new Uint8Array(islands.length);
  for (let i = 0; i < islands.length; i += 1) {
    const island = islands[i];
    const usable = island.contours.filter((contour) => contour.length >= 3);
    if (usable.length === 0) {
      evenOdd[i] = 0;
      counts.push(0);
      continue;
    }
    evenOdd[i] = island.evenOdd ? 1 : 0;
    counts.push(usable.length);
    contours.push(...usable);
  }
  if (contours.length === 0) {
    return [];
  }

  const packed = packChains(contours, 3);
  const out = api.resolveFootprint(packed.coords, packed.lengths, new Uint32Array(counts), evenOdd);
  try {
    return unpackContours(out.takeCoords(), out.takeLengths());
  } finally {
    out.free();
  }
}

/** 0 stroke graphic, 1 filled island, 2 dark pour, 3 clear pour. */
type LayerItemKind = 0 | 1 | 2 | 3;

/** 0 trace, 1 pour, 2 pad. Stroke items ignore this and come back as traces. */
type LayerItemSource = 0 | 1 | 2;

export interface LayerFlattenItem {
  kind: LayerItemKind;
  chains: Point[][];
  radius: number;
  closed: boolean[];
  evenOdd: boolean;
  source: LayerItemSource;
}

interface LayerFlattenIsland {
  contours: Point[][];
  evenOdd: boolean;
  source: LayerItemSource;
}

/**
 * One plotted layer in, filled islands out, in the same order as `items`.
 * A dark pour consumes the following clear item. Returns null when the kernel is not loaded.
 */
export function flattenBoardLayer(items: LayerFlattenItem[]): LayerFlattenIsland[] | null {
  const api = clipperKernel();
  if (!api) {
    return null;
  }
  if (items.length === 0) {
    return [];
  }

  const chains: Point[][] = [];
  const kinds = new Uint8Array(items.length);
  const counts = new Uint32Array(items.length);
  const radii = new Float64Array(items.length);
  const evenOdd = new Uint8Array(items.length);
  const sources = new Uint8Array(items.length);
  const closedFlags: number[] = [];

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const usable = item.chains.filter((chain, chainIndex) => {
      const min = item.kind === 0 ? 2 : 3;
      if (chain.length < min) {
        return false;
      }
      if (item.kind === 0) {
        closedFlags.push(item.closed[chainIndex] ? 1 : 0);
      }
      return true;
    });
    kinds[i] = item.kind;
    counts[i] = usable.length;
    radii[i] = item.radius;
    evenOdd[i] = item.evenOdd ? 1 : 0;
    sources[i] = item.source;
    chains.push(...usable);
  }

  const packed = packChains(chains, 2);
  const out = api.flattenLayer(
    packed.coords,
    packed.lengths,
    kinds,
    counts,
    radii,
    new Uint8Array(closedFlags),
    evenOdd,
    sources,
  );
  try {
    const contours = unpackContours(out.takeCoords(), out.takeLengths());
    const islandCounts = out.takeIslandCounts();
    const islandEven = out.takeEvenOdd();
    const islandSources = out.takeSources();
    const islands: LayerFlattenIsland[] = [];
    let cursor = 0;
    for (let i = 0; i < islandCounts.length; i += 1) {
      const count = islandCounts[i];
      const source = islandSources[i];
      islands.push({
        contours: contours.slice(cursor, cursor + count),
        evenOdd: islandEven[i] === 1,
        source: source === 1 || source === 2 ? source : 0,
      });
      cursor += count;
    }
    return islands;
  } finally {
    out.free();
  }
}

export interface OffsetRingIsland {
  /** Closed contour-parallel passes, outer ring first. */
  rings: Point[][];
  /** Wide core left for a hatch. */
  residual: Point[][];
}

/**
 * Contour-parallel rings for every island in one kernel call.
 * Returns null when the kernel is not loaded.
 */
export function planOffsetRings(
  islands: Point[][][],
  options: { pitch: number; margin: number; spotRadius: number },
): OffsetRingIsland[] | null {
  const api = clipperKernel();
  if (!api) {
    return null;
  }
  if (islands.length === 0) {
    return [];
  }

  const contours: Point[][] = [];
  const counts = new Uint32Array(islands.length);
  for (let i = 0; i < islands.length; i += 1) {
    const usable = islands[i].filter((contour) => contour.length >= 3);
    counts[i] = usable.length;
    contours.push(...usable);
  }

  const packed = packChains(contours, 3);
  const out = api.offsetRings(
    packed.coords,
    packed.lengths,
    counts,
    options.pitch,
    options.margin,
    options.spotRadius,
  );
  try {
    const rings = unpackContours(out.takeRingCoords(), out.takeRingLengths());
    const ringCounts = out.takeRingCounts();
    const residual = unpackContours(out.takeResidualCoords(), out.takeResidualLengths());
    const residualCounts = out.takeResidualCounts();
    const result: OffsetRingIsland[] = [];
    let ringCursor = 0;
    let residualCursor = 0;
    const count = Math.max(ringCounts.length, residualCounts.length);
    for (let i = 0; i < count; i += 1) {
      const ringCount = ringCounts[i] ?? 0;
      const residualCount = residualCounts[i] ?? 0;
      result.push({
        rings: rings.slice(ringCursor, ringCursor + ringCount),
        residual: residual.slice(residualCursor, residualCursor + residualCount),
      });
      ringCursor += ringCount;
      residualCursor += residualCount;
    }
    return result;
  } finally {
    out.free();
  }
}

/**
 * Stroke footprint of every centerline, one kernel call.
 * A closed centerline is closed by repeating its first point, then buffered open
 * so letter counters stay holes. `result[i]` aligns with `chains[i]` and is empty
 * when the stroke vanishes. Returns null when the kernel is not loaded.
 */
export function bufferCorridors(
  chains: { points: Point[]; radius: number; closed: boolean }[],
): Point[][][] | null {
  const api = clipperKernel();
  if (!api) {
    return null;
  }
  if (chains.length === 0) {
    return [];
  }

  const usable: { index: number; points: Point[] }[] = [];
  for (let i = 0; i < chains.length; i += 1) {
    if (chains[i].points.length >= 2) {
      usable.push({ index: i, points: chains[i].points });
    }
  }
  const packed = packChains(
    usable.map((chain) => chain.points),
    2,
  );
  const radii = new Float64Array(usable.length);
  const closed = new Uint8Array(usable.length);
  for (let i = 0; i < usable.length; i += 1) {
    radii[i] = chains[usable[i].index].radius;
    closed[i] = chains[usable[i].index].closed ? 1 : 0;
  }
  const out = api.bufferCorridors(packed.coords, packed.lengths, radii, closed);
  try {
    const contours = unpackContours(out.takeCoords(), out.takeLengths());
    const counts = out.takeCounts();
    const islands: Point[][][] = chains.map(() => []);
    let cursor = 0;
    for (let i = 0; i < counts.length && i < usable.length; i += 1) {
      const count = counts[i];
      islands[usable[i].index] = contours.slice(cursor, cursor + count);
      cursor += count;
    }
    return islands;
  } finally {
    out.free();
  }
}

interface ConnectedFootprint {
  itemIndices: number[];
  contours: Point[][];
}

/**
 * Group touching footprints, union each group, then close pinch necks.
 * Item indices point back at `items`. Returns null when the kernel is not loaded.
 */
export function connectFootprints(
  items: Point[][][],
  touchMargin: number,
  heal: number,
): ConnectedFootprint[] | null {
  const api = clipperKernel();
  if (!api) {
    return null;
  }
  if (items.length === 0) {
    return [];
  }

  const contours: Point[][] = [];
  const counts = new Uint32Array(items.length);
  for (let i = 0; i < items.length; i += 1) {
    const usable = items[i].filter((contour) => contour.length >= 3);
    counts[i] = usable.length;
    contours.push(...usable);
  }
  const packed = packChains(contours, 3);
  const out = api.connectFootprints(packed.coords, packed.lengths, counts, touchMargin, heal);
  try {
    const indices = out.takeItemIndices();
    const itemCounts = out.takeItemCounts();
    const merged = unpackContours(out.takeCoords(), out.takeLengths());
    const contourCounts = out.takeContourCounts();
    const components: ConnectedFootprint[] = [];
    let indexCursor = 0;
    let contourCursor = 0;
    const count = Math.max(itemCounts.length, contourCounts.length);
    for (let i = 0; i < count; i += 1) {
      const itemCount = itemCounts[i] ?? 0;
      const contourCount = contourCounts[i] ?? 0;
      components.push({
        itemIndices: Array.from(indices.slice(indexCursor, indexCursor + itemCount)),
        contours: merged.slice(contourCursor, contourCursor + contourCount),
      });
      indexCursor += itemCount;
      contourCursor += contourCount;
    }
    return components;
  } finally {
    out.free();
  }
}

export interface SerpentineHatchIsland {
  chains: Point[][];
  travel: HatchSegment[];
}

/**
 * Scanline hatch and serpentine bridges for every island in one call.
 * `evenOdd[i]` is the compound flag (`evenOdd || polys.length > 1`).
 * Returns null when the kernel is not loaded.
 */
export function hatchSerpentineIslands(
  islands: Point[][][],
  evenOdd: boolean[],
  margins: number[],
  pitch: number,
  bridgeGap: number,
): SerpentineHatchIsland[] | null {
  const api = clipperKernel();
  if (!api) {
    return null;
  }
  if (islands.length === 0) {
    return [];
  }

  const contours: Point[][] = [];
  const counts = new Uint32Array(islands.length);
  const flags = new Uint8Array(islands.length);
  const marginValues = new Float64Array(islands.length);
  for (let i = 0; i < islands.length; i += 1) {
    const usable = islands[i].filter((contour) => contour.length >= 3);
    counts[i] = usable.length;
    flags[i] = evenOdd[i] ? 1 : 0;
    marginValues[i] = margins[i] ?? 0;
    contours.push(...usable);
  }
  const packed = packChains(contours, 3);
  const out = api.hatchSerpentine(
    packed.coords,
    packed.lengths,
    counts,
    flags,
    marginValues,
    pitch,
    bridgeGap,
  );
  try {
    const chains = unpackContours(out.takeChainCoords(), out.takeChainLengths());
    const chainCounts = out.takeChainCounts();
    const travelCoords = out.takeTravelCoords();
    const travelCounts = out.takeTravelCounts();
    const result: SerpentineHatchIsland[] = [];
    let chainCursor = 0;
    let travelCursor = 0;
    const count = Math.max(chainCounts.length, travelCounts.length);
    for (let i = 0; i < count; i += 1) {
      const chainCount = chainCounts[i] ?? 0;
      const travelCount = travelCounts[i] ?? 0;
      const travel: HatchSegment[] = [];
      for (let k = 0; k < travelCount; k += 1) {
        const at = travelCursor + k * 4;
        travel.push({
          x1: travelCoords[at],
          y1: travelCoords[at + 1],
          x2: travelCoords[at + 2],
          y2: travelCoords[at + 3],
        });
      }
      travelCursor += travelCount * 4;
      result.push({
        chains: chains.slice(chainCursor, chainCursor + chainCount),
        travel,
      });
      chainCursor += chainCount;
    }
    return result;
  } finally {
    out.free();
  }
}

export interface PreparedPour {
  /** Even-odd union used as the hatch region. */
  resolved: Point[][];
  /** Closed kerf outline, plus slivers the inset dropped. Empty when outline is off. */
  outlines: Point[][];
}

/**
 * Even-odd union of every pour, and kerf outlines where `outline` is set.
 * Returns null when the kernel is not loaded.
 */
export function preparePourFills(
  islands: Point[][][],
  outline: boolean,
  spotRadius: number,
): PreparedPour[] | null {
  const api = clipperKernel();
  if (!api) {
    return null;
  }
  if (islands.length === 0) {
    return [];
  }

  const contours: Point[][] = [];
  const counts = new Uint32Array(islands.length);
  const flags = new Uint8Array(islands.length);
  for (let i = 0; i < islands.length; i += 1) {
    const usable = islands[i].filter((contour) => contour.length >= 3);
    counts[i] = usable.length;
    flags[i] = outline ? 1 : 0;
    contours.push(...usable);
  }
  const packed = packChains(contours, 3);
  const out = api.preparePours(packed.coords, packed.lengths, counts, flags, spotRadius);
  try {
    const resolved = unpackContours(out.takeResolvedCoords(), out.takeResolvedLengths());
    const resolvedCounts = out.takeResolvedCounts();
    const outlines = unpackContours(out.takeOutlineCoords(), out.takeOutlineLengths());
    const outlineCounts = out.takeOutlineCounts();
    const result: PreparedPour[] = [];
    let resolvedCursor = 0;
    let outlineCursor = 0;
    const count = Math.max(resolvedCounts.length, outlineCounts.length);
    for (let i = 0; i < count; i += 1) {
      const resolvedCount = resolvedCounts[i] ?? 0;
      const outlineCount = outlineCounts[i] ?? 0;
      result.push({
        resolved: resolved.slice(resolvedCursor, resolvedCursor + resolvedCount),
        outlines: outlines.slice(outlineCursor, outlineCursor + outlineCount),
      });
      resolvedCursor += resolvedCount;
      outlineCursor += outlineCount;
    }
    return result;
  } finally {
    out.free();
  }
}

/**
 * One parallel offset per centerline.
 * Slot `i` is empty when that offset disappears. Returns null when the kernel is not loaded.
 */
export function offsetCenterlines(
  centerlines: Point[][],
  deltas: number[],
  closed: boolean,
): Point[][] | null {
  const api = clipperKernel();
  if (!api) {
    return null;
  }
  if (centerlines.length === 0) {
    return [];
  }

  let verts = 0;
  for (const chain of centerlines) {
    verts += chain.length;
  }
  const coords = new Float64Array(verts * 2);
  const lengths = new Uint32Array(centerlines.length);
  const deltaValues = new Float64Array(centerlines.length);
  const flags = new Uint8Array(centerlines.length);
  let cursor = 0;
  for (let i = 0; i < centerlines.length; i += 1) {
    const chain = centerlines[i];
    lengths[i] = chain.length;
    deltaValues[i] = deltas[i] ?? 0;
    flags[i] = closed ? 1 : 0;
    for (let k = 0; k < chain.length; k += 1) {
      coords[cursor] = chain[k][0];
      coords[cursor + 1] = chain[k][1];
      cursor += 2;
    }
  }

  const out = api.offsetCenterlines(coords, lengths, deltaValues, flags);
  try {
    return unpackContours(out.takeCoords(), out.takeLengths());
  } finally {
    out.free();
  }
}

/**
 * Closed polygon offset of each contour on its own.
 * A vanished inset keeps the original ring. Returns null when the kernel is not loaded.
 */
export function offsetClosedEach(contours: Point[][], delta: number): Point[][] | null {
  const api = clipperKernel();
  if (!api) {
    return null;
  }
  if (contours.length === 0) {
    return [];
  }

  let verts = 0;
  for (const contour of contours) {
    verts += contour.length;
  }
  const coords = new Float64Array(verts * 2);
  const lengths = new Uint32Array(contours.length);
  let cursor = 0;
  for (let i = 0; i < contours.length; i += 1) {
    const contour = contours[i];
    lengths[i] = contour.length;
    for (let k = 0; k < contour.length; k += 1) {
      coords[cursor] = contour[k][0];
      coords[cursor + 1] = contour[k][1];
      cursor += 2;
    }
  }

  const out = api.offsetClosedEach(coords, lengths, delta);
  try {
    return unpackContours(out.takeCoords(), out.takeLengths());
  } finally {
    out.free();
  }
}

interface MergedTrace {
  centerline: Point[];
  width: number;
  closed: boolean;
}

/**
 * Join open centerlines of the same width. The first matching pair wins, then
 * the scan starts over. Returns null when the kernel is not loaded.
 */
export function mergeTraceCenterlines(
  traces: MergedTrace[],
  tolerance: number,
): MergedTrace[] | null {
  const api = clipperKernel();
  if (!api) {
    return null;
  }
  if (traces.length === 0) {
    return [];
  }

  let verts = 0;
  for (const trace of traces) {
    verts += trace.centerline.length;
  }
  const coords = new Float64Array(verts * 2);
  const lengths = new Uint32Array(traces.length);
  const widths = new Float64Array(traces.length);
  const closed = new Uint8Array(traces.length);
  let cursor = 0;
  for (let i = 0; i < traces.length; i += 1) {
    const trace = traces[i];
    lengths[i] = trace.centerline.length;
    widths[i] = trace.width;
    closed[i] = trace.closed ? 1 : 0;
    for (let k = 0; k < trace.centerline.length; k += 1) {
      coords[cursor] = trace.centerline[k][0];
      coords[cursor + 1] = trace.centerline[k][1];
      cursor += 2;
    }
  }

  const out = api.mergeTraces(coords, lengths, widths, closed, tolerance);
  try {
    const lines = unpackContours(out.takeCoords(), out.takeLengths());
    const widthValues = out.takeWidths();
    const closedFlags = out.takeClosed();
    if (lines.length !== widthValues.length || lines.length !== closedFlags.length) {
      return null;
    }
    return lines.map((centerline, index) => ({
      centerline,
      width: widthValues[index],
      closed: closedFlags[index] === 1,
    }));
  } finally {
    out.free();
  }
}

export type OffsetFeatureJob =
  | { kind: "trace"; centerline: Point[]; width: number; closed: boolean; clip: Point[] }
  | { kind: "circle"; cx: number; cy: number; r: number }
  | { kind: "rect"; x: number; y: number; xSize: number; ySize: number }
  | { kind: "polygon"; points: Point[] };

interface OffsetFeatureFill {
  chains: Point[][];
  ringCount: number;
}

/**
 * Thin centerlines and standalone pad rings in one call.
 * A trace job is the narrow centerline plus its clip polygon.
 * Returns null when the kernel is not loaded.
 */
export function fillOffsetFeatures(
  jobs: OffsetFeatureJob[],
  pitch: number,
  spotRadius: number,
  margin: number,
): OffsetFeatureFill[] | null {
  const api = clipperKernel();
  if (!api) {
    return null;
  }
  if (jobs.length === 0) {
    return [];
  }

  const kinds = new Uint8Array(jobs.length);
  const scalars = new Float64Array(jobs.length * 4);
  const geomCounts = new Uint32Array(jobs.length);
  const paths: Point[][] = [];
  for (let i = 0; i < jobs.length; i += 1) {
    const job = jobs[i];
    const base = i * 4;
    if (job.kind === "trace") {
      kinds[i] = 0;
      scalars[base] = job.width;
      scalars[base + 1] = job.closed ? 1 : 0;
      geomCounts[i] = 2;
      paths.push(job.centerline, job.clip);
    } else if (job.kind === "circle") {
      kinds[i] = 1;
      scalars[base] = job.cx;
      scalars[base + 1] = job.cy;
      scalars[base + 2] = job.r;
    } else if (job.kind === "rect") {
      kinds[i] = 2;
      scalars[base] = job.x;
      scalars[base + 1] = job.y;
      scalars[base + 2] = job.xSize;
      scalars[base + 3] = job.ySize;
    } else {
      kinds[i] = 3;
      geomCounts[i] = 1;
      paths.push(job.points);
    }
  }

  let verts = 0;
  for (const path of paths) {
    verts += path.length;
  }
  const coords = new Float64Array(verts * 2);
  const lengths = new Uint32Array(paths.length);
  let cursor = 0;
  for (let i = 0; i < paths.length; i += 1) {
    const path = paths[i];
    lengths[i] = path.length;
    for (let k = 0; k < path.length; k += 1) {
      coords[cursor] = path[k][0];
      coords[cursor + 1] = path[k][1];
      cursor += 2;
    }
  }

  const out = api.fillOffsetFeatures(
    kinds,
    scalars,
    coords,
    lengths,
    geomCounts,
    pitch,
    spotRadius,
    margin,
  );
  try {
    const chains = unpackContours(out.takeChainCoords(), out.takeChainLengths());
    const chainCounts = out.takeChainCounts();
    const ringCounts = out.takeRingCounts();
    if (chainCounts.length !== jobs.length || ringCounts.length !== jobs.length) {
      return null;
    }
    const result: OffsetFeatureFill[] = [];
    let chainCursor = 0;
    for (let i = 0; i < jobs.length; i += 1) {
      const count = chainCounts[i] ?? 0;
      result.push({
        chains: chains.slice(chainCursor, chainCursor + count).filter((chain) => chain.length >= 2),
        ringCount: ringCounts[i] ?? 0,
      });
      chainCursor += count;
    }
    return result;
  } finally {
    out.free();
  }
}

/** Nearest-neighbor visit order. Null when the kernel is not loaded. */
export function drillVisitOrder(
  hits: { x: number; y: number; r: number; x2?: number; y2?: number }[],
): Uint32Array | null {
  const api = clipperKernel();
  if (!api || hits.length <= 1) {
    return null;
  }
  const count = hits.length;
  const x = new Float64Array(count);
  const y = new Float64Array(count);
  const r = new Float64Array(count);
  const x2 = new Float64Array(count);
  const y2 = new Float64Array(count);
  for (let i = 0; i < count; i += 1) {
    const hit = hits[i];
    x[i] = hit.x;
    y[i] = hit.y;
    r[i] = hit.r;
    x2[i] = hit.x2 ?? Number.NaN;
    y2[i] = hit.y2 ?? Number.NaN;
  }
  const order = api.orderDrillHits(x, y, r, x2, y2);
  if (order.length !== count) {
    return null;
  }
  const seen = new Uint8Array(count);
  for (let i = 0; i < count; i += 1) {
    const index = order[i];
    if (index >= count || seen[index] !== 0) {
      return null;
    }
    seen[index] = 1;
  }
  return order;
}

/** Every isolation pass of one copper footprint. Pass `i` sits at `start + i * step`. */
export function isolationRings(
  copper: Point[][],
  start: number,
  step: number,
  passes: number,
): Point[][] | null {
  const api = clipperKernel();
  if (!api) {
    return null;
  }
  const usable = copper.filter((contour) => contour.length >= 3);
  if (usable.length === 0 || passes <= 0) {
    return [];
  }
  const packed = packChains(usable, 3);
  const out = api.isolationRings(packed.coords, packed.lengths, start, step, passes);
  try {
    return unpackContours(out.takeCoords(), out.takeLengths());
  } finally {
    out.free();
  }
}

/**
 * subject − clip (e.g. board outline minus copper for clear fill).
 * Returns null when the kernel is not loaded.
 */
export function differenceBoardPolygons(
  subject: Point[][],
  clip: Point[][],
): Point[][] | null {
  const api = clipperKernel();
  if (!api) {
    return null;
  }
  const subjectPacked = packContours(subject);
  if (subjectPacked.lengths.length === 0) {
    return [];
  }
  const clipPacked = packContours(clip);
  if (clipPacked.lengths.length === 0) {
    return unpackContours(subjectPacked.coords, subjectPacked.lengths);
  }
  const out = api.differenceNonzero(
    subjectPacked.coords,
    subjectPacked.lengths,
    clipPacked.coords,
    clipPacked.lengths,
  );
  try {
    return unpackContours(out.takeCoords(), out.takeLengths());
  } finally {
    out.free();
  }
}

function unpackChains(coords: Float64Array, lengths: Uint32Array, kinds: Uint8Array): EngraveChain[] {
  const chains: EngraveChain[] = [];
  let cursor = 0;
  for (let i = 0; i < lengths.length; i += 1) {
    const count = lengths[i];
    const points: [number, number][] = new Array(count);
    for (let k = 0; k < count; k += 1) {
      points[k] = [coords[cursor], coords[cursor + 1]];
      cursor += 2;
    }
    chains.push({ points, kind: kinds[i] === 1 ? "pour" : "trace" });
  }
  return chains;
}

function unpackTravel(coords: Float64Array): HatchSegment[] {
  const segments: HatchSegment[] = [];
  for (let i = 0; i + 3 < coords.length; i += 4) {
    segments.push({
      x1: coords[i],
      y1: coords[i + 1],
      x2: coords[i + 2],
      y2: coords[i + 3],
    });
  }
  return segments;
}

/** Flip a mesh the same way display chains flip plot Y. */
export function flipCamMeshY(mesh: CamMesh): CamMesh {
  const segments = mesh.segments.slice();
  for (let i = 1; i < segments.length; i += 2) {
    segments[i] = -segments[i];
  }
  const ringCoords = mesh.ringCoords.slice();
  for (let i = 1; i < ringCoords.length; i += 2) {
    ringCoords[i] = -ringCoords[i];
  }
  return { segments, ringCoords, ringLengths: mesh.ringLengths };
}

function unpackToolpathPlan(plan: {
  takeChainCoords: () => Float64Array;
  takeChainLengths: () => Uint32Array;
  takeChainKinds: () => Uint8Array;
  takeTravelCoords: () => Float64Array;
  takeMeshSegments: () => Float64Array;
  takeMeshRingCoords: () => Float64Array;
  takeMeshRingLengths: () => Uint32Array;
  serpentineRegions: number;
  traceRegions: number;
  ringCount: number;
  regionCount: number;
  free: () => void;
}): BoardHatchPlan {
  try {
    return {
      chains: unpackChains(plan.takeChainCoords(), plan.takeChainLengths(), plan.takeChainKinds()),
      travelSegments: unpackTravel(plan.takeTravelCoords()),
      mesh: {
        segments: plan.takeMeshSegments(),
        ringCoords: plan.takeMeshRingCoords(),
        ringLengths: plan.takeMeshRingLengths(),
      },
      serpentineRegions: plan.serpentineRegions,
      traceRegions: plan.traceRegions,
      ringCount: plan.ringCount,
      regionCount: plan.regionCount,
    };
  } finally {
    plan.free();
  }
}

/**
 * Flatten plot items + hatch in one kernel call (default engrave path).
 * Returns null when the wasm kernel is not loaded yet.
 */
export function planOperationFromItems(
  items: LayerFlattenItem[],
  params: ExposureCamParams,
  margin: number,
  layerType: string | null | undefined,
): BoardHatchPlan | null {
  const api = clipperKernel();
  if (!api || typeof api.planOperation !== "function") {
    return null;
  }
  if (items.length === 0) {
    return {
      chains: [],
      travelSegments: [],
      mesh: { segments: new Float64Array(), ringCoords: new Float64Array(), ringLengths: new Uint32Array() },
      serpentineRegions: 0,
      traceRegions: 0,
      ringCount: 0,
      regionCount: 0,
    };
  }

  const chains: Point[][] = [];
  const kinds = new Uint8Array(items.length);
  const counts = new Uint32Array(items.length);
  const radii = new Float64Array(items.length);
  const evenOdd = new Uint8Array(items.length);
  const sources = new Uint8Array(items.length);
  const closedFlags: number[] = [];

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const usable = item.chains.filter((chain, chainIndex) => {
      const min = item.kind === 0 ? 2 : 3;
      if (chain.length < min) {
        return false;
      }
      if (item.kind === 0) {
        closedFlags.push(item.closed[chainIndex] ? 1 : 0);
      }
      return true;
    });
    kinds[i] = item.kind;
    counts[i] = usable.length;
    radii[i] = item.radius;
    evenOdd[i] = item.evenOdd ? 1 : 0;
    sources[i] = item.source;
    chains.push(...usable);
  }

  const packed = packChains(chains, 2);
  const plan = api.planOperation(
    packed.coords,
    packed.lengths,
    kinds,
    counts,
    radii,
    new Uint8Array(closedFlags),
    evenOdd,
    sources,
    params.rowStep,
    margin,
    params.spotRadius,
    layerType === "silkscreen",
  );
  return unpackToolpathPlan(plan);
}

/**
 * One kernel call: fill regions in, engrave chains and a preview mesh out.
 * Returns null when the wasm kernel is not loaded yet.
 */
export function planBoardHatch(
  regions: RenderFillRegion[],
  params: ExposureCamParams,
  margin: number,
  layerType: string | null | undefined,
): BoardHatchPlan | null {
  const api = clipperKernel();
  if (!api) {
    return null;
  }

  const layer = new api.BoardLayer();
  try {
    for (const region of regions) {
      const packed = packContours(region.contours);
      layer.addIsland(packed.coords, packed.lengths, region.evenOdd, region.strokeFootprint === true);
    }
    const plan = layer.planHatch(
      params.rowStep,
      margin,
      params.spotRadius,
      layerType === "silkscreen",
    );
    return unpackToolpathPlan(plan);
  } finally {
    layer.free();
  }
}

import type { FlattenedLayer } from "../layer";
import type { Point } from "../cam/extractGeometry";
import type { BoardLayerScene, BoardScene } from "./boardScene";
import type { BoardViewMode } from "./viewMode";

/** Realistic PCB palette for the composite board view. */
const PALETTE = {
  substrate: "#0d1f12",
  copper: "#b87333",
  copperPad: "#d9b46b",
  maskTint: "#0f7a39",
  maskAlpha: 0.74,
  silk: "#f4f6f8",
  paste: "#b9c2cc",
  drill: "#07090a",
  outline: "#e8b431",
} as const;

export interface BoardDrawOptions {
  cssWidth: number;
  cssHeight: number;
  boardWidthPx: number;
  boardHeightPx: number;
  pan: { x: number; y: number };
  totalScale: number;
  viewMode: BoardViewMode;
  flipHorizontal: boolean;
}

/** Main-thread canvas or worker OffscreenCanvas. */
export type PaintSurface = HTMLCanvasElement | OffscreenCanvas;

type PaintContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

interface LayerPaths {
  /**
   * One Path2D per flattened island.
   * Pads and traces stay separate islands — packing them into one Path2D makes
   * overlapping winding cancel (looks like a boolean cutout on the pad).
   */
  fills: { path: Path2D; rule: CanvasFillRule }[];
  hasFill: boolean;
  /** Centerline strokes (board outline). */
  strokes: { width: number; path: Path2D }[];
}

interface RetainedLayerPaths {
  fingerprint: string;
  paths: LayerPaths;
}

interface RetainedLayerRaster {
  fingerprint: string;
  canvas: PaintSurface;
}

/**
 * Paths follow the flattened geometry, not the scene wrapper.
 * Color/opacity restroke used to refill them; they are now rasterized once and blitted.
 */
const layerPathCache = new WeakMap<FlattenedLayer, RetainedLayerPaths>();
/** Opaque board-space paint of one layer in one color. Opacity is applied at blit time. */
const layerRasterCache = new WeakMap<FlattenedLayer, RetainedLayerRaster>();
/** Soldermask with openings already knocked out (board space). */
const maskRasterCache = new WeakMap<FlattenedLayer, RetainedLayerRaster>();

function cacheFingerprint(
  viewBox: [number, number, number, number],
  boardWidthPx: number,
  boardHeightPx: number,
): string {
  return `${boardWidthPx.toFixed(2)}x${boardHeightPx.toFixed(2)}|${viewBox[0]},${viewBox[1]},${viewBox[2]},${viewBox[3]}`;
}

/**
 * Project plot coordinates (Y-up) into top-view board pixels (Y-down).
 *
 * The bottom/flip mirror is a pure X reflection about boardWidthPx, so it is applied
 * later via the canvas transform — paths are always cached in the top orientation.
 */
function makeProjector(
  viewBox: [number, number, number, number],
  boardWidthPx: number,
  boardHeightPx: number,
): (x: number, yPlot: number) => [number, number] {
  const [vbX, vbY, vbW, vbH] = viewBox;
  return (x: number, yPlot: number) => {
    const bx = ((x - vbX) / vbW) * boardWidthPx;
    const by = ((-yPlot - vbY) / vbH) * boardHeightPx;
    return [bx, by];
  };
}

function appendContour(
  path: Path2D,
  contour: Point[],
  project: (x: number, y: number) => [number, number],
  close: boolean,
): void {
  if (contour.length < 2) {
    return;
  }
  const [sx, sy] = project(contour[0][0], contour[0][1]);
  path.moveTo(sx, sy);
  for (let i = 1; i < contour.length; i += 1) {
    const [px, py] = project(contour[i][0], contour[i][1]);
    path.lineTo(px, py);
  }
  if (close) {
    path.closePath();
  }
}

function buildLayerPaths(
  flattened: FlattenedLayer,
  project: (x: number, y: number) => [number, number],
): LayerPaths {
  const fills: { path: Path2D; rule: CanvasFillRule }[] = [];
  const strokes: { width: number; path: Path2D }[] = [];

  if (flattened.strokeOnly) {
    for (const island of flattened.islands) {
      const path = new Path2D();
      for (const contour of island.contours) {
        appendContour(path, contour, project, false);
      }
      strokes.push({ width: island.strokeWidth ?? 0.01, path });
    }
    return { fills, hasFill: false, strokes };
  }

  for (const island of flattened.islands) {
    const path = new Path2D();
    for (const contour of island.contours) {
      appendContour(path, contour, project, true);
    }
    fills.push({ path, rule: island.evenOdd ? "evenodd" : "nonzero" });
  }

  return { fills, hasFill: fills.length > 0, strokes };
}

function pathsFor(
  layer: BoardLayerScene,
  viewBox: [number, number, number, number],
  opts: BoardDrawOptions,
): LayerPaths {
  const fingerprint = cacheFingerprint(viewBox, opts.boardWidthPx, opts.boardHeightPx);
  const cached = layerPathCache.get(layer.flattened);
  if (cached && cached.fingerprint === fingerprint) {
    return cached.paths;
  }

  const paths = buildLayerPaths(layer.flattened, makeProjector(viewBox, opts.boardWidthPx, opts.boardHeightPx));
  layerPathCache.set(layer.flattened, { fingerprint, paths });
  return paths;
}

function strokeWidthBoardPx(
  strokeWidthSource: number,
  viewBox: [number, number, number, number],
  boardWidthPx: number,
): number {
  return (strokeWidthSource / viewBox[2]) * boardWidthPx;
}

/** Layers relevant to the current board side, grouped by role. */
function groupByRole(layers: BoardLayerScene[]): {
  copper: BoardLayerScene[];
  soldermask: BoardLayerScene[];
  silkscreen: BoardLayerScene[];
  solderpaste: BoardLayerScene[];
  drill: BoardLayerScene[];
  outline: BoardLayerScene[];
} {
  return {
    copper: layers.filter((l) => l.type === "copper"),
    soldermask: layers.filter((l) => l.type === "soldermask"),
    silkscreen: layers.filter((l) => l.type === "silkscreen"),
    solderpaste: layers.filter((l) => l.type === "solderpaste"),
    drill: layers.filter((l) => l.type === "drill"),
    outline: layers.filter((l) => l.type === "outline"),
  };
}

function deviceSize(opts: BoardDrawOptions, dpr: number): { w: number; h: number } {
  return {
    w: Math.max(1, Math.round(opts.cssWidth * dpr)),
    h: Math.max(1, Math.round(opts.cssHeight * dpr)),
  };
}

/** Apply dpr base + pan/zoom + side/flip mirror so board-px paths land on screen. */
function applyBoardTransform(
  ctx: PaintContext,
  opts: BoardDrawOptions,
  dpr: number,
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.translate(opts.pan.x, opts.pan.y);
  ctx.scale(opts.totalScale, opts.totalScale);
  // Bottom view / flip button mirror the board in CSS on the stage content.
  // Bitmaps stay in the top orientation so flip does not restroke them.
}

function createRasterSurface(
  existing: PaintSurface | undefined,
  boardWidthPx: number,
  boardHeightPx: number,
): PaintSurface {
  const w = Math.max(1, Math.round(boardWidthPx));
  const h = Math.max(1, Math.round(boardHeightPx));
  const canvas =
    existing ??
    (typeof OffscreenCanvas !== "undefined"
      ? new OffscreenCanvas(w, h)
      : document.createElement("canvas"));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  return canvas;
}

function paintLayerRaster(
  canvas: PaintSurface,
  paths: LayerPaths,
  color: string,
  viewBox: [number, number, number, number],
  boardWidthPx: number,
): void {
  const ctx = canvas.getContext("2d") as PaintContext | null;
  if (!ctx) {
    return;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.globalAlpha = 1;

  if (paths.hasFill) {
    ctx.fillStyle = color;
    for (const fill of paths.fills) {
      ctx.fill(fill.path, fill.rule);
    }
  }

  if (paths.strokes.length > 0) {
    ctx.strokeStyle = color;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (const stroke of paths.strokes) {
      const widthBoard = strokeWidthBoardPx(stroke.width, viewBox, boardWidthPx);
      ctx.lineWidth = Math.max(widthBoard, 1);
      ctx.stroke(stroke.path);
    }
  }
}

/**
 * Opaque board-space bitmap for one layer + color.
 * Opacity and flip are applied later when the bitmap is blitted.
 */
function rasterFor(
  layer: BoardLayerScene,
  color: string,
  viewBox: [number, number, number, number],
  opts: BoardDrawOptions,
): PaintSurface | null {
  const paths = pathsFor(layer, viewBox, opts);
  if (!paths.hasFill && paths.strokes.length === 0) {
    return null;
  }

  const fingerprint = `${cacheFingerprint(viewBox, opts.boardWidthPx, opts.boardHeightPx)}|${color}`;
  const cached = layerRasterCache.get(layer.flattened);
  if (cached && cached.fingerprint === fingerprint) {
    return cached.canvas;
  }

  const canvas = createRasterSurface(cached?.canvas, opts.boardWidthPx, opts.boardHeightPx);
  paintLayerRaster(canvas, paths, color, viewBox, opts.boardWidthPx);
  layerRasterCache.set(layer.flattened, { fingerprint, canvas });
  return canvas;
}

function blitLayer(
  ctx: PaintContext,
  raster: PaintSurface,
  alpha: number,
  boardWidthPx: number,
  boardHeightPx: number,
): void {
  if (!(alpha > 0)) {
    return;
  }
  ctx.globalAlpha = alpha;
  ctx.drawImage(raster, 0, 0, boardWidthPx, boardHeightPx);
  ctx.globalAlpha = 1;
}

function roleColor(layers: BoardLayerScene[], fallback: string): string {
  return layers.find((layer) => layer.customColor)?.customColor ?? fallback;
}

/** Mask openings fingerprint — geometry only; tint color is separate. */
function maskOpeningsKey(
  layers: BoardLayerScene[],
  viewBox: [number, number, number, number],
  opts: BoardDrawOptions,
): string {
  return [
    cacheFingerprint(viewBox, opts.boardWidthPx, opts.boardHeightPx),
    ...layers.map((layer) => layer.id),
  ].join("|");
}

/**
 * Board-space soldermask with openings knocked out.
 * Retained so opacity/flip of other layers does not rebuild the knockout.
 */
function soldermaskRaster(
  layers: BoardLayerScene[],
  viewBox: [number, number, number, number],
  opts: BoardDrawOptions,
  tint: string,
): PaintSurface | null {
  if (layers.length === 0) {
    return null;
  }

  // WeakMap needs a stable geometry owner — scene objects are rebuilt on opacity.
  const cacheOwner = layers[0].flattened;
  const fingerprint = `${maskOpeningsKey(layers, viewBox, opts)}|${tint}`;
  const cached = maskRasterCache.get(cacheOwner);
  if (cached && cached.fingerprint === fingerprint) {
    return cached.canvas;
  }

  const canvas = createRasterSurface(cached?.canvas, opts.boardWidthPx, opts.boardHeightPx);
  const ctx = canvas.getContext("2d") as PaintContext | null;
  if (!ctx) {
    return null;
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.globalAlpha = 1;
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, opts.boardWidthPx, opts.boardHeightPx);
  ctx.globalCompositeOperation = "destination-out";
  for (const layer of layers) {
    const paths = pathsFor(layer, viewBox, opts);
    if (!paths.hasFill) {
      continue;
    }
    ctx.fillStyle = "#000";
    for (const fill of paths.fills) {
      ctx.fill(fill.path, fill.rule);
    }
  }
  ctx.globalCompositeOperation = "source-over";

  maskRasterCache.set(cacheOwner, { fingerprint, canvas });
  return canvas;
}

/**
 * Composite PCB look: substrate → copper → translucent soldermask (with pad openings)
 * → drill knockout → solder paste → silkscreen → board edge.
 *
 * Layer geometry is kept as board-space bitmaps. Opacity, flip, and bottom view only
 * blit those bitmaps — they do not refill the Path2D stack.
 */
function drawComposite(
  ctx: PaintContext,
  scene: BoardScene,
  opts: BoardDrawOptions,
  dpr: number,
): void {
  const roles = groupByRole(scene.layers);
  const { boardWidthPx, boardHeightPx } = opts;

  applyBoardTransform(ctx, opts, dpr);

  // Substrate
  ctx.fillStyle = PALETTE.substrate;
  ctx.fillRect(0, 0, boardWidthPx, boardHeightPx);

  for (const layer of roles.copper) {
    const raster = rasterFor(layer, layer.customColor ?? PALETTE.copper, scene.viewBox, opts);
    if (raster) {
      blitLayer(ctx, raster, layer.opacity, boardWidthPx, boardHeightPx);
    }
  }

  if (roles.soldermask.length > 0) {
    const mask = soldermaskRaster(
      roles.soldermask,
      scene.viewBox,
      opts,
      roleColor(roles.soldermask, PALETTE.maskTint),
    );
    if (mask) {
      blitLayer(ctx, mask, PALETTE.maskAlpha, boardWidthPx, boardHeightPx);
    }
  }

  for (const layer of roles.drill) {
    const raster = rasterFor(layer, layer.customColor ?? PALETTE.drill, scene.viewBox, opts);
    if (raster) {
      blitLayer(ctx, raster, 1, boardWidthPx, boardHeightPx);
    }
  }

  for (const layer of roles.solderpaste) {
    const raster = rasterFor(layer, layer.customColor ?? PALETTE.paste, scene.viewBox, opts);
    if (raster) {
      blitLayer(ctx, raster, layer.opacity * 0.9, boardWidthPx, boardHeightPx);
    }
  }

  for (const layer of roles.silkscreen) {
    const raster = rasterFor(layer, layer.customColor ?? PALETTE.silk, scene.viewBox, opts);
    if (raster) {
      blitLayer(ctx, raster, layer.opacity, boardWidthPx, boardHeightPx);
    }
  }

  for (const layer of roles.outline) {
    const raster = rasterFor(layer, layer.customColor ?? PALETTE.outline, scene.viewBox, opts);
    if (raster) {
      blitLayer(ctx, raster, 1, boardWidthPx, boardHeightPx);
    }
  }
}

/** Per-layer inspection: each visible layer drawn flat in its own color. */
function drawLayersFlat(
  ctx: PaintContext,
  scene: BoardScene,
  opts: BoardDrawOptions,
  dpr: number,
): void {
  applyBoardTransform(ctx, opts, dpr);

  // Drill holes drawn last so they stay visible over copper/soldermask — component
  // mounting holes sit inside pads and would otherwise be hidden by later layers.
  const ordered = [
    ...scene.layers.filter((l) => l.type !== "drill"),
    ...scene.layers.filter((l) => l.type === "drill"),
  ];

  for (const layer of ordered) {
    const raster = rasterFor(layer, layer.color, scene.viewBox, opts);
    if (raster) {
      blitLayer(ctx, raster, layer.opacity, opts.boardWidthPx, opts.boardHeightPx);
    }
  }
}

/** Resolve DPR for board paint (main thread or explicit worker value). */
export function resolveBoardPaintDpr(opts: BoardDrawOptions, devicePixelRatio = 1): number {
  const MAX_SIDE = 8192;
  // Full-board canvases are already large; retina doubles GPU memory for little gain.
  const cssPixels = Math.max(1, opts.cssWidth * opts.cssHeight);
  let dpr = Math.min(devicePixelRatio || 1, cssPixels > 1_500_000 ? 1 : 2);
  const cssEdge = Math.max(opts.cssWidth, opts.cssHeight);
  if (cssEdge * dpr > MAX_SIDE) {
    dpr = MAX_SIDE / cssEdge;
  }
  return Math.max(dpr, 0.25);
}

/**
 * Paint a board scene onto any surface (DOM canvas or OffscreenCanvas).
 * Does not touch CSS — callers size the display element separately.
 */
export function drawBoardOnSurface(
  canvas: PaintSurface,
  scene: BoardScene,
  opts: BoardDrawOptions,
  dpr: number,
): void {
  if (opts.cssWidth <= 0 || opts.cssHeight <= 0) {
    return;
  }

  const { w, h } = deviceSize(opts, dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  if (canvas.width < 1 || canvas.height < 1) {
    return;
  }

  const ctx = canvas.getContext("2d") as PaintContext | null;
  if (!ctx) {
    return;
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);

  if (scene.layers.length === 0) {
    return;
  }

  if (scene.viewMode === "layers") {
    drawLayersFlat(ctx, scene, opts, dpr);
  } else {
    drawComposite(ctx, scene, opts, dpr);
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

export function drawBoard(
  canvas: HTMLCanvasElement,
  scene: BoardScene,
  opts: BoardDrawOptions,
): void {
  const dpr = resolveBoardPaintDpr(
    opts,
    typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
  );
  if (canvas.style.width !== `${opts.cssWidth}px`) {
    canvas.style.width = `${opts.cssWidth}px`;
  }
  if (canvas.style.height !== `${opts.cssHeight}px`) {
    canvas.style.height = `${opts.cssHeight}px`;
  }
  drawBoardOnSurface(canvas, scene, opts, dpr);
}

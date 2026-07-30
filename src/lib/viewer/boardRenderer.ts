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

interface LayerPaths {
  /** Fill subpaths grouped by fill rule (cannot mix in one Path2D). */
  fillEvenOdd: Path2D;
  fillNonZero: Path2D;
  hasFill: boolean;
  /** Centerline strokes (board outline). */
  strokes: { width: number; path: Path2D }[];
}

interface ScenePathCache {
  fingerprint: string;
  byLayerId: Map<string, LayerPaths>;
}

const sceneCache = new WeakMap<BoardScene, ScenePathCache>();

function cacheFingerprint(boardWidthPx: number, boardHeightPx: number): string {
  return `${boardWidthPx.toFixed(2)}x${boardHeightPx.toFixed(2)}`;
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
  const fillEvenOdd = new Path2D();
  const fillNonZero = new Path2D();
  const strokes: { width: number; path: Path2D }[] = [];
  let hasFill = false;

  if (flattened.strokeOnly) {
    for (const island of flattened.islands) {
      const path = new Path2D();
      for (const contour of island.contours) {
        appendContour(path, contour, project, false);
      }
      strokes.push({ width: island.strokeWidth ?? 0.01, path });
    }
    return { fillEvenOdd, fillNonZero, hasFill: false, strokes };
  }

  for (const island of flattened.islands) {
    const target = island.evenOdd ? fillEvenOdd : fillNonZero;
    for (const contour of island.contours) {
      appendContour(target, contour, project, true);
    }
    hasFill = true;
  }

  return { fillEvenOdd, fillNonZero, hasFill, strokes };
}

function getScenePaths(scene: BoardScene, opts: BoardDrawOptions): ScenePathCache {
  const fingerprint = cacheFingerprint(opts.boardWidthPx, opts.boardHeightPx);
  const cached = sceneCache.get(scene);
  if (cached && cached.fingerprint === fingerprint) {
    return cached;
  }

  const project = makeProjector(scene.viewBox, opts.boardWidthPx, opts.boardHeightPx);
  const byLayerId = new Map<string, LayerPaths>();
  for (const layer of scene.layers) {
    byLayerId.set(layer.id, buildLayerPaths(layer.flattened, project));
  }

  const next: ScenePathCache = { fingerprint, byLayerId };
  sceneCache.set(scene, next);
  return next;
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

function fillLayer(
  ctx: CanvasRenderingContext2D,
  paths: LayerPaths,
  color: string,
  alpha: number,
): void {
  if (!paths.hasFill) {
    return;
  }
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.fill(paths.fillNonZero, "nonzero");
  ctx.fill(paths.fillEvenOdd, "evenodd");
  ctx.globalAlpha = 1;
}

function deviceSize(opts: BoardDrawOptions, dpr: number): { w: number; h: number } {
  return {
    w: Math.max(1, Math.round(opts.cssWidth * dpr)),
    h: Math.max(1, Math.round(opts.cssHeight * dpr)),
  };
}

/** Apply dpr base + pan/zoom + side/flip mirror so board-px paths land on screen. */
function applyBoardTransform(
  ctx: CanvasRenderingContext2D,
  opts: BoardDrawOptions,
  dpr: number,
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.translate(opts.pan.x, opts.pan.y);
  ctx.scale(opts.totalScale, opts.totalScale);
  const mirror = (opts.viewMode === "bottom") !== opts.flipHorizontal;
  if (mirror) {
    ctx.translate(opts.boardWidthPx, 0);
    ctx.scale(-1, 1);
  }
}

let maskCanvas: HTMLCanvasElement | null = null;

function getMaskCanvas(w: number, h: number): HTMLCanvasElement {
  if (!maskCanvas) {
    maskCanvas = document.createElement("canvas");
  }
  if (maskCanvas.width !== w || maskCanvas.height !== h) {
    maskCanvas.width = w;
    maskCanvas.height = h;
  }
  return maskCanvas;
}

/**
 * Composite PCB look: substrate → copper → translucent soldermask (with pad openings)
 * → drill knockout → solder paste → silkscreen → board edge.
 *
 * Uses the realistic PCB palette by default; per-layer custom colors override the
 * matching role when the user has set them.
 */
function roleColor(layers: BoardLayerScene[], fallback: string): string {
  return layers.find((layer) => layer.customColor)?.customColor ?? fallback;
}

function drawComposite(
  ctx: CanvasRenderingContext2D,
  scene: BoardScene,
  cache: ScenePathCache,
  opts: BoardDrawOptions,
  dpr: number,
): void {
  const roles = groupByRole(scene.layers);
  const { boardWidthPx, boardHeightPx } = opts;

  applyBoardTransform(ctx, opts, dpr);

  // Substrate
  ctx.fillStyle = PALETTE.substrate;
  ctx.fillRect(0, 0, boardWidthPx, boardHeightPx);

  // Copper
  for (const layer of roles.copper) {
    const paths = cache.byLayerId.get(layer.id);
    if (paths) {
      fillLayer(ctx, paths, layer.customColor ?? PALETTE.copper, layer.opacity);
    }
  }

  // Soldermask — translucent tint everywhere except openings (pads). Rendered in an
  // offscreen buffer so we can knock the openings out before compositing with alpha.
  if (roles.soldermask.length > 0) {
    const { w, h } = deviceSize(opts, dpr);
    const buffer = getMaskCanvas(w, h);
    const mctx = buffer.getContext("2d");
    if (mctx) {
      mctx.setTransform(1, 0, 0, 1, 0, 0);
      mctx.clearRect(0, 0, w, h);
      applyBoardTransform(mctx, opts, dpr);
      mctx.fillStyle = roleColor(roles.soldermask, PALETTE.maskTint);
      mctx.fillRect(0, 0, boardWidthPx, boardHeightPx);
      mctx.globalCompositeOperation = "destination-out";
      for (const layer of roles.soldermask) {
        const paths = cache.byLayerId.get(layer.id);
        if (paths) {
          fillLayer(mctx, paths, "#000", 1);
        }
      }
      mctx.globalCompositeOperation = "source-over";

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = PALETTE.maskAlpha;
      ctx.drawImage(buffer, 0, 0);
      ctx.restore();
    }
  }

  // Pad openings already reveal the copper beneath the mask knockout above.
  applyBoardTransform(ctx, opts, dpr);

  // Drill holes — drawn right after the mask so the bare hole sits on top of the
  // copper/mask and never gets covered by solder paste on the pad.
  for (const layer of roles.drill) {
    const paths = cache.byLayerId.get(layer.id);
    if (paths) {
      fillLayer(ctx, paths, layer.customColor ?? PALETTE.drill, 1);
    }
  }

  // Solder paste
  for (const layer of roles.solderpaste) {
    const paths = cache.byLayerId.get(layer.id);
    if (paths) {
      fillLayer(ctx, paths, layer.customColor ?? PALETTE.paste, layer.opacity * 0.9);
    }
  }

  // Silkscreen
  for (const layer of roles.silkscreen) {
    const paths = cache.byLayerId.get(layer.id);
    if (paths) {
      fillLayer(ctx, paths, layer.customColor ?? PALETTE.silk, layer.opacity);
    }
  }

  // Board edge
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const layer of roles.outline) {
    const paths = cache.byLayerId.get(layer.id);
    if (!paths) {
      continue;
    }
    ctx.strokeStyle = layer.customColor ?? PALETTE.outline;
    for (const stroke of paths.strokes) {
      const widthBoard = strokeWidthBoardPx(stroke.width, scene.viewBox, boardWidthPx);
      ctx.lineWidth = Math.max(widthBoard, 1 / opts.totalScale);
      ctx.stroke(stroke.path);
    }
  }
}

/** Per-layer inspection: each visible layer drawn flat in its own color. */
function drawLayersFlat(
  ctx: CanvasRenderingContext2D,
  scene: BoardScene,
  cache: ScenePathCache,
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
    const paths = cache.byLayerId.get(layer.id);
    if (!paths) {
      continue;
    }
    if (paths.strokes.length > 0) {
      ctx.strokeStyle = layer.color;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.globalAlpha = layer.opacity;
      for (const stroke of paths.strokes) {
        const widthBoard = strokeWidthBoardPx(stroke.width, scene.viewBox, opts.boardWidthPx);
        ctx.lineWidth = Math.max(widthBoard, 1 / opts.totalScale);
        ctx.stroke(stroke.path);
      }
      ctx.globalAlpha = 1;
    }
    fillLayer(ctx, paths, layer.color, layer.opacity);
  }
}

export function drawBoard(
  canvas: HTMLCanvasElement,
  scene: BoardScene,
  opts: BoardDrawOptions,
): void {
  if (opts.cssWidth <= 0 || opts.cssHeight <= 0) {
    return;
  }

  // Match camCanvas: stay under WKWebView's ~16384px side limit at high DPR.
  const MAX_SIDE = 16384;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssEdge = Math.max(opts.cssWidth, opts.cssHeight);
  if (cssEdge * dpr > MAX_SIDE) {
    dpr = MAX_SIDE / cssEdge;
  }
  const { w, h } = deviceSize(opts, dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    canvas.style.width = `${opts.cssWidth}px`;
    canvas.style.height = `${opts.cssHeight}px`;
  }

  if (canvas.width < 1 || canvas.height < 1) {
    return;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return;
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);

  if (scene.layers.length === 0) {
    return;
  }

  const cache = getScenePaths(scene, opts);

  if (scene.viewMode === "layers") {
    drawLayersFlat(ctx, scene, cache, opts, dpr);
  } else {
    drawComposite(ctx, scene, cache, opts, dpr);
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

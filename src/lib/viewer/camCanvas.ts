import type { EngraveChain } from "../cam/serpentine";
import type { CamMesh } from "../cam/boardPlan";
import { loopPassProgress } from "./jobDisplayMap";

import {
  buildEngraveChainRanges,
  forEachEngraveRange,
  nearestDistanceOnPath,
  pointAtDistance,
  type EngravePathIndex,
} from "./camEngravePath";
import type { BoardViewMode } from "./viewMode";

const MIN_STROKE_PX = 1.25;
const MIN_OVERLAY_STROKE_PX = 2.25;
const CAM_BURN_RGBA = "rgba(255, 68, 102, 0.38)";
/** Drilled hole preview: a dark bore fill ringed with the machine accent. */
const CAM_DRILL_FILL_RGBA = "rgba(18, 22, 30, 0.55)";
const CAM_DRILL_RING_RGBA = "rgba(110, 210, 255, 1)";
/** Swept-tool band for helical circle-milling toolpaths. */
const CAM_MILL_PATH_RGBA = "rgba(86, 210, 255, 0.32)";
/** Tool-center axis (not a second outline) — kept thin/dashed so the halo reads as the cutter. */
const CAM_MILL_CENTER_RGBA = "rgba(210, 240, 255, 0.9)";

/** Per Z-pass colors so stacked outline pecks stay distinguishable. */
const MILL_PASS_PALETTE: { band: string; center: string }[] = [
  { band: "rgba(86, 210, 255, 0.34)", center: "rgba(200, 240, 255, 0.95)" },
  { band: "rgba(255, 170, 60, 0.36)", center: "rgba(255, 210, 120, 0.95)" },
  { band: "rgba(110, 230, 150, 0.34)", center: "rgba(180, 255, 200, 0.95)" },
  { band: "rgba(255, 120, 190, 0.34)", center: "rgba(255, 190, 220, 0.95)" },
  { band: "rgba(170, 140, 255, 0.34)", center: "rgba(210, 195, 255, 0.95)" },
  { band: "rgba(255, 110, 100, 0.34)", center: "rgba(255, 180, 170, 0.95)" },
];

function millPassStyle(passIndex: number): { band: string; center: string } {
  return MILL_PASS_PALETTE[((passIndex % MILL_PASS_PALETTE.length) + MILL_PASS_PALETTE.length) % MILL_PASS_PALETTE.length];
}
const WORK_AREA_FILL_RGBA = "rgba(150, 165, 180, 0.10)";
const WORK_AREA_RGBA = "rgba(190, 205, 220, 0.78)";
const WORK_AREA_SLOT_RGBA = "rgba(40, 50, 65, 0.28)";
const WORK_AREA_SLOT_LIP_RGBA = "rgba(120, 135, 155, 0.18)";
const WORK_ZERO_RGBA = "rgba(100, 205, 255, 0.9)";

export interface CamCanvasDrawOptions {
  chains: EngraveChain[];
  /** Hatch mesh from the board kernel. When set, the static overlay strokes this instead of `chains`. */
  mesh?: CamMesh | null;
  viewBox: [number, number, number, number];
  boardWidthPx: number;
  boardHeightPx: number;
  spotDiameterSource: number;
  /** Mill tool diameter (source units) — width of a `path` (circle-milling) sweep. */
  toolDiameterSource?: number;
  viewMode: BoardViewMode;
  flipHorizontal: boolean;
  pan: { x: number; y: number };
  totalScale: number;
  /**
   * CSS scale applied to the board content wrapper. Overlay canvases live inside
   * that transform, so screen-stable strokes must be drawn as `px / cssScale`.
   */
  cssScale?: number;
  /** Render closed chains as drilled bores (filled discs) instead of burn lines. */
  drillMode?: boolean;
  /** Override head position in source/display coords (G-code timed sim). */
  headOverride?: [number, number] | null;
  /**
   * Multi Z-pass sim: cumulative G1 XY cut (mm) vs one display-loop length.
   * When set, completed laps stay on canvas in distinct colors.
   */
  simCutDistMm?: number;
  simLoopLengthMm?: number;
  simTotalCutMm?: number;
}

interface SimBurnState {
  accCanvas: HTMLCanvasElement;
  lastTraveled: number;
  segmentHint: number;
  fingerprint: string;
  pathIndex: EngravePathIndex;
}

const simBurnState = new WeakMap<HTMLCanvasElement, SimBurnState>();

function isClosedRing(points: [number, number][]): boolean {
  if (points.length < 3) {
    return false;
  }
  const [fx, fy] = points[0];
  const [lx, ly] = points[points.length - 1];
  return Math.hypot(fx - lx, fy - ly) < 1e-6;
}

/** Board pixels in the top orientation. Bottom view and the flip button mirror later. */
function projectTopBoardPx(
  x: number,
  y: number,
  viewBox: [number, number, number, number],
  boardWidthPx: number,
  boardHeightPx: number,
): [number, number] {
  const boardPxX = ((x - viewBox[0]) / viewBox[2]) * boardWidthPx;
  const boardPxY = ((y - viewBox[1]) / viewBox[3]) * boardHeightPx;
  return [boardPxX, boardPxY];
}

function sourceToBoardPx(
  x: number,
  y: number,
  viewBox: [number, number, number, number],
  boardWidthPx: number,
  boardHeightPx: number,
  viewMode: BoardViewMode,
  flipHorizontal: boolean,
): [number, number] {
  const [boardPxX, boardPxY] = projectTopBoardPx(x, y, viewBox, boardWidthPx, boardHeightPx);
  // Board/CAM flip in CSS. Stage-level overlays (head, zero) pass the real
  // bottom/flip flags here so markers stay glued to the mirrored artwork.
  const mirrors = (viewMode === "bottom") !== flipHorizontal;
  return [mirrors ? boardWidthPx - boardPxX : boardPxX, boardPxY];
}

function sourceToScreen(
  x: number,
  y: number,
  viewBox: [number, number, number, number],
  boardWidthPx: number,
  boardHeightPx: number,
  viewMode: BoardViewMode,
  flipHorizontal: boolean,
  pan: { x: number; y: number },
  totalScale: number,
): [number, number] {
  const [boardPxX, boardPxY] = sourceToBoardPx(
    x,
    y,
    viewBox,
    boardWidthPx,
    boardHeightPx,
    viewMode,
    flipHorizontal,
  );
  return [pan.x + totalScale * boardPxX, pan.y + totalScale * boardPxY];
}

/** Safari / WKWebView (Tauri) reject canvases beyond this on a side — draw calls then no-op. */
const MAX_CANVAS_SIDE_PX = 8192;

function bindDisplayCanvas(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
): { ctx: CanvasRenderingContext2D; dpr: number } | null {
  if (cssWidth <= 0 || cssHeight <= 0) {
    return null;
  }

  // Prefer retina on small surfaces; full-board CAM buffers skip DPR 2 — WebKit
  // GPU ("Graphics and Media") otherwise mirrors multi‑MB canvases into GiB.
  const cssPixels = Math.max(1, cssWidth * cssHeight);
  let dpr = Math.min(window.devicePixelRatio || 1, cssPixels > 1_500_000 ? 1 : 2);
  const cssEdge = Math.max(cssWidth, cssHeight);
  if (cssEdge * dpr > MAX_CANVAS_SIDE_PX) {
    dpr = MAX_CANVAS_SIDE_PX / cssEdge;
  }

  let pixelWidth = Math.max(1, Math.round(cssWidth * dpr));
  let pixelHeight = Math.max(1, Math.round(cssHeight * dpr));

  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    // WebKit may clamp/zero a too-large buffer — shrink until allocation sticks.
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      const fitted = Math.max(
        1,
        Math.min(canvas.width || MAX_CANVAS_SIDE_PX, canvas.height || MAX_CANVAS_SIDE_PX, MAX_CANVAS_SIDE_PX),
      );
      const scale = fitted / cssEdge;
      dpr = scale;
      pixelWidth = Math.max(1, Math.round(cssWidth * dpr));
      pixelHeight = Math.max(1, Math.round(cssHeight * dpr));
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
  }

  if (canvas.width < 1 || canvas.height < 1) {
    return null;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return null;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, dpr };
}

function prepareDisplayCanvas(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
): CanvasRenderingContext2D | null {
  const bound = bindDisplayCanvas(canvas, cssWidth, cssHeight);
  if (!bound) {
    return null;
  }
  bound.ctx.clearRect(0, 0, cssWidth, cssHeight);
  return bound.ctx;
}

function spotBoardPx(options: CamCanvasDrawOptions): number {
  const viewBoxWidth = options.viewBox[2];
  return viewBoxWidth > 0 ? (options.spotDiameterSource / viewBoxWidth) * options.boardWidthPx : 0;
}

function screenStablePx(desiredPx: number, cssScale: number | undefined): number {
  const scale = cssScale && cssScale > 1e-6 ? cssScale : 1;
  return desiredPx / scale;
}

function spotLineWidthScreen(options: CamCanvasDrawOptions): number {
  return Math.max(spotBoardPx(options) * options.totalScale, MIN_STROKE_PX);
}

function spotLineWidthBoard(options: CamCanvasDrawOptions): number {
  const scale = Math.max(options.totalScale, 0.01);
  return Math.max(spotBoardPx(options), MIN_STROKE_PX / scale);
}

function simFingerprint(options: CamCanvasDrawOptions): string {
  return [
    options.boardWidthPx,
    options.boardHeightPx,
    options.chains.length,
    options.spotDiameterSource,
    options.viewBox.join(","),
  ].join("|");
}

function ensureAccCanvas(
  displayCanvas: HTMLCanvasElement,
  options: CamCanvasDrawOptions,
  pathIndex: EngravePathIndex,
): SimBurnState {
  const fingerprint = simFingerprint(options);
  const existing = simBurnState.get(displayCanvas);

  if (
    existing &&
    existing.fingerprint === fingerprint &&
    existing.pathIndex === pathIndex &&
    existing.accCanvas.width === Math.max(1, Math.round(options.boardWidthPx)) &&
    existing.accCanvas.height === Math.max(1, Math.round(options.boardHeightPx))
  ) {
    return existing;
  }

  const accCanvas = existing?.accCanvas ?? document.createElement("canvas");
  accCanvas.width = Math.max(1, Math.round(options.boardWidthPx));
  accCanvas.height = Math.max(1, Math.round(options.boardHeightPx));

  const ctx = accCanvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, accCanvas.width, accCanvas.height);
  }

  const state: SimBurnState = {
    accCanvas,
    lastTraveled: 0,
    segmentHint: 0,
    fingerprint,
    pathIndex,
  };
  simBurnState.set(displayCanvas, state);
  return state;
}

function strokeBoardSegment(
  ctx: CanvasRenderingContext2D,
  from: [number, number],
  to: [number, number],
  options: CamCanvasDrawOptions,
  lineCap: CanvasLineCap,
  lineWidth: number,
  style: string = CAM_BURN_RGBA,
): void {
  const [x0, y0] = projectTopBoardPx(
    from[0],
    from[1],
    options.viewBox,
    options.boardWidthPx,
    options.boardHeightPx,
  );
  const [x1, y1] = projectTopBoardPx(
    to[0],
    to[1],
    options.viewBox,
    options.boardWidthPx,
    options.boardHeightPx,
  );

  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.lineCap = lineCap;
  ctx.lineJoin = "round";
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = style;
  ctx.stroke();
}

function drawBurnRangeBoard(
  ctx: CanvasRenderingContext2D,
  options: CamCanvasDrawOptions,
  pathIndex: EngravePathIndex,
  startDistance: number,
  endDistance: number,
  startHint: number,
  paint?: { style: string; lineWidth: number },
): number {
  const style = paint?.style ?? CAM_BURN_RGBA;
  const lineWidth = paint?.lineWidth ?? spotLineWidthBoard(options);
  return forEachEngraveRange(pathIndex, startDistance, endDistance, startHint, (from, to, lineCap) => {
    strokeBoardSegment(ctx, from, to, options, lineCap, lineWidth, style);
  });
}

/** Source length of one stroke width, so a rewind can repaint the cut cap. */
function burnWidthSource(options: CamCanvasDrawOptions, lineWidthPx: number): number {
  const viewW = options.viewBox[2];
  const boardW = options.boardWidthPx;
  if (!(viewW > 0) || !(boardW > 0)) {
    return 0;
  }
  return (lineWidthPx * viewW) / boardW;
}

/** Fill a closed chain as a drilled bore (disc + ring) in screen pixels. */
function fillHoleScreen(
  ctx: CanvasRenderingContext2D,
  chain: EngraveChain,
  options: CamCanvasDrawOptions,
  erase = false,
): void {
  const { points } = chain;
  if (points.length < 3) {
    return;
  }

  ctx.beginPath();
  for (let i = 0; i < points.length; i += 1) {
    const [sx, sy] = sourceToScreen(
      points[i][0],
      points[i][1],
      options.viewBox,
      options.boardWidthPx,
      options.boardHeightPx,
      options.viewMode,
      options.flipHorizontal,
      options.pan,
      options.totalScale,
    );
    if (i === 0) {
      ctx.moveTo(sx, sy);
    } else {
      ctx.lineTo(sx, sy);
    }
  }
  ctx.closePath();

  if (erase) {
    ctx.fillStyle = "#000";
    ctx.strokeStyle = "#000";
    ctx.lineWidth = screenStablePx(MIN_OVERLAY_STROKE_PX, options.cssScale) + 2;
  } else {
    ctx.fillStyle = CAM_DRILL_FILL_RGBA;
    ctx.strokeStyle = CAM_DRILL_RING_RGBA;
    ctx.lineWidth = screenStablePx(MIN_OVERLAY_STROKE_PX, options.cssScale);
  }
  ctx.fill();
  ctx.stroke();
}

const HEAD_MARKER_RGBA = "rgba(100, 205, 255, 0.95)";
const HEAD_TOOL_FILL_RGBA = "rgba(86, 210, 255, 0.16)";
const HEAD_TOOL_EDGE_RGBA = "rgba(180, 235, 255, 0.95)";

function toolRadiusScreenPx(
  toolDiameterSource: number | undefined,
  viewBox: [number, number, number, number],
  boardWidthPx: number,
  totalScale: number,
): number {
  const viewBoxWidth = viewBox[2];
  const toolSource = toolDiameterSource ?? 0;
  if (!(toolSource > 0) || !(viewBoxWidth > 0)) {
    return 0;
  }
  return ((toolSource / 2) / viewBoxWidth) * boardWidthPx * totalScale;
}

/** Toolhead glyph: true-scale cutter disc (when known) + crosshair at the center. */
function paintHeadGlyph(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  cssScale?: number,
  toolRadiusPx = 0,
): void {
  const stroke = screenStablePx(1.75, cssScale);
  const arm = screenStablePx(14, cssScale);
  const dot = screenStablePx(2, cssScale);

  if (toolRadiusPx > 0.5) {
    ctx.fillStyle = HEAD_TOOL_FILL_RGBA;
    ctx.strokeStyle = HEAD_TOOL_EDGE_RGBA;
    ctx.lineWidth = stroke;
    ctx.beginPath();
    ctx.arc(sx, sy, toolRadiusPx, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    const ring = screenStablePx(9, cssScale);
    ctx.strokeStyle = HEAD_MARKER_RGBA;
    ctx.lineWidth = stroke;
    ctx.beginPath();
    ctx.arc(sx, sy, ring, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.strokeStyle = HEAD_MARKER_RGBA;
  ctx.lineWidth = stroke;
  ctx.beginPath();
  ctx.moveTo(sx - arm, sy);
  ctx.lineTo(sx + arm, sy);
  ctx.moveTo(sx, sy - arm);
  ctx.lineTo(sx, sy + arm);
  ctx.stroke();

  ctx.fillStyle = HEAD_MARKER_RGBA;
  ctx.beginPath();
  ctx.arc(sx, sy, dot, 0, Math.PI * 2);
  ctx.fill();
}

function drawLaserHead(
  ctx: CanvasRenderingContext2D,
  point: [number, number],
  options: CamCanvasDrawOptions,
  _radius: number,
): void {
  const [sx, sy] = sourceToScreen(
    point[0],
    point[1],
    options.viewBox,
    options.boardWidthPx,
    options.boardHeightPx,
    options.viewMode,
    options.flipHorizontal,
    options.pan,
    options.totalScale,
  );

  const millR = options.drillMode
    ? toolRadiusScreenPx(
        options.toolDiameterSource,
        options.viewBox,
        options.boardWidthPx,
        options.totalScale,
      )
    : 0;
  paintHeadGlyph(ctx, sx, sy, options.cssScale, millR);
}

export function resetCamSimulationBurn(displayCanvas: HTMLCanvasElement): void {
  const state = simBurnState.get(displayCanvas);
  if (!state) {
    return;
  }

  const ctx = state.accCanvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, state.accCanvas.width, state.accCanvas.height);
  }
  state.lastTraveled = 0;
  state.segmentHint = 0;
  clearMillTrail(displayCanvas);
}

function strokeMillSegmentScreen(
  ctx: CanvasRenderingContext2D,
  from: [number, number],
  to: [number, number],
  options: CamCanvasDrawOptions,
  bandPx: number,
  centerPx: number,
  colors: { band: string; center: string } = {
    band: CAM_MILL_PATH_RGBA,
    center: CAM_MILL_CENTER_RGBA,
  },
  eraseWidth?: number,
): void {
  const [sx0, sy0] = sourceToScreen(
    from[0],
    from[1],
    options.viewBox,
    options.boardWidthPx,
    options.boardHeightPx,
    options.viewMode,
    options.flipHorizontal,
    options.pan,
    options.totalScale,
  );
  const [sx1, sy1] = sourceToScreen(
    to[0],
    to[1],
    options.viewBox,
    options.boardWidthPx,
    options.boardHeightPx,
    options.viewMode,
    options.flipHorizontal,
    options.pan,
    options.totalScale,
  );

  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (eraseWidth != null) {
    ctx.beginPath();
    ctx.moveTo(sx0, sy0);
    ctx.lineTo(sx1, sy1);
    ctx.strokeStyle = "#000";
    ctx.lineWidth = eraseWidth;
    ctx.setLineDash([]);
    ctx.stroke();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(sx0, sy0);
  ctx.lineTo(sx1, sy1);
  ctx.strokeStyle = colors.band;
  ctx.lineWidth = bandPx;
  ctx.setLineDash([]);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(sx0, sy0);
  ctx.lineTo(sx1, sy1);
  ctx.strokeStyle = colors.center;
  ctx.lineWidth = centerPx;
  ctx.setLineDash([
    screenStablePx(5, options.cssScale),
    screenStablePx(4, options.cssScale),
  ]);
  ctx.stroke();
  ctx.setLineDash([]);
}

function millBandWidthScreen(options: CamCanvasDrawOptions): { bandPx: number; centerPx: number } {
  const viewBoxWidth = options.viewBox[2];
  const toolSource = options.toolDiameterSource ?? 0;
  const centerPx = screenStablePx(1.35, options.cssScale);
  const bandPx =
    viewBoxWidth > 0
      ? Math.max(
          (toolSource / viewBoxWidth) * options.boardWidthPx * options.totalScale,
          centerPx * 4,
        )
      : centerPx * 4;
  return { bandPx, centerPx };
}

function drawMillRangeScreen(
  ctx: CanvasRenderingContext2D,
  options: CamCanvasDrawOptions,
  pathIndex: EngravePathIndex,
  startDistance: number,
  endDistance: number,
  startHint: number,
  colors?: { band: string; center: string },
  eraseWidth?: number,
): number {
  const { bandPx, centerPx } = millBandWidthScreen(options);
  const style = colors ?? { band: CAM_MILL_PATH_RGBA, center: CAM_MILL_CENTER_RGBA };
  return forEachEngraveRange(pathIndex, startDistance, endDistance, startHint, (from, to) => {
    strokeMillSegmentScreen(ctx, from, to, options, bandPx, centerPx, style, eraseWidth);
  });
}

function isHoleJobChains(chains: EngraveChain[]): boolean {
  const drawable = chains.filter((chain) => chain.points.length >= 2);
  if (drawable.length === 0) {
    return false;
  }
  if (drawable.some((chain) => chain.kind === "bore")) {
    return true;
  }
  // Several separate closed paths → drill holes, not a board outline.
  return drawable.length > 3;
}

/** -1 keeps the single-pass mill colors. Zero and up index the Z-pass palette. */
const MILL_PASS_DEFAULT = -1;

interface MillStrokeOp {
  kind: "stroke";
  start: number;
  end: number;
  pass: number;
}

interface MillBoreOp {
  kind: "bore";
  chainIndex: number;
}

type MillOp = MillStrokeOp | MillBoreOp;

interface SimMillState {
  accCanvas: HTMLCanvasElement;
  fingerprint: string;
  cssWidth: number;
  cssHeight: number;
  dpr: number;
  ops: MillOp[];
  pathIndex: EngravePathIndex;
  segmentHint: number;
}

const simMillState = new WeakMap<HTMLCanvasElement, SimMillState>();

function pushMillStroke(ops: MillOp[], start: number, end: number, pass: number): void {
  if (end > start + 1e-9) {
    ops.push({ kind: "stroke", start, end, pass });
  }
}

/**
 * Drill sim ops: hole-by-hole. Circle-milled holes may stack colored perimeter
 * passes; plunge bores appear when that hole is reached. Within the active hole,
 * current-pass paint follows the toolhead.
 */
function collectHoleOps(
  options: CamCanvasDrawOptions,
  pathIndex: EngravePathIndex,
  clampedTravel: number,
): MillOp[] {
  const ops: MillOp[] = [];
  const ranges = buildEngraveChainRanges(options.chains);
  if (ranges.length === 0 || !(pathIndex.totalLength > 0)) {
    return ops;
  }

  const totalCut = options.simTotalCutMm ?? 0;
  const cutDist = options.simCutDistMm ?? 0;
  const pathLenMm = options.simLoopLengthMm ?? 0;
  const head = options.headOverride ?? null;

  const pathRanges = ranges.filter((range) => range.kind !== "bore");
  const pathLenTotal = pathRanges.reduce((sum, range) => sum + range.length, 0);
  const useCut = totalCut > 1e-6 && pathLenTotal > 1e-9;
  const mmPerUnit =
    pathLenMm > 1e-6 && pathIndex.totalLength > 1e-9
      ? pathLenMm / pathIndex.totalLength
      : 1;

  let pathCutCursor = 0;

  for (const range of ranges) {
    if (range.kind === "bore") {
      if (clampedTravel > range.start + 1e-9) {
        ops.push({ kind: "bore", chainIndex: range.chainIndex });
      }
      continue;
    }

    const frac = range.length / pathLenTotal;
    const holeCutBudget = useCut ? totalCut * frac : 0;
    const holeLoopMm = range.length * mmPerUnit;

    let localCut = 0;
    let active = false;
    let done = false;

    if (useCut && holeCutBudget > 1e-9) {
      if (cutDist >= pathCutCursor + holeCutBudget - 1e-9) {
        done = true;
        localCut = holeCutBudget;
      } else if (cutDist > pathCutCursor + 1e-9) {
        active = true;
        localCut = cutDist - pathCutCursor;
      }
      pathCutCursor += holeCutBudget;
    } else if (clampedTravel >= range.end - 1e-9) {
      done = true;
    } else if (clampedTravel > range.start + 1e-9) {
      active = true;
    }

    if (!done && !active) {
      continue;
    }

    const multiPass = useCut && holeLoopMm > 1e-6 && holeCutBudget > holeLoopMm * 1.02;
    if (multiPass) {
      const pass = loopPassProgress(localCut, holeCutBudget, holeLoopMm, range.length);
      for (let i = 0; i < pass.completedPasses; i += 1) {
        pushMillStroke(ops, range.start, range.end, i);
      }
      let localTravel = pass.traveledInPass;
      if (head && active) {
        const along = nearestDistanceOnPath(pathIndex, head, range.start, range.end);
        const pt = pointAtDistance(pathIndex, along);
        if (pt && Math.hypot(head[0] - pt[0], head[1] - pt[1]) <= holeLoopMm * 0.08) {
          // Exact lock to the tool — cutDist alone runs slightly ahead on helical moves.
          localTravel = along - range.start;
        }
      }
      pushMillStroke(
        ops,
        range.start,
        range.start + Math.min(range.length, localTravel),
        pass.completedPasses,
      );
      continue;
    }

    let localTravel = done
      ? range.length
      : useCut && holeCutBudget > 1e-9
        ? Math.max(0, Math.min(1, localCut / holeCutBudget)) * range.length
        : Math.max(0, Math.min(range.length, clampedTravel - range.start));

    if (head && active) {
      const along = nearestDistanceOnPath(pathIndex, head, range.start, range.end);
      const pt = pointAtDistance(pathIndex, along);
      if (pt && Math.hypot(head[0] - pt[0], head[1] - pt[1]) <= holeLoopMm * 0.08) {
        localTravel = along - range.start;
      }
    }

    pushMillStroke(ops, range.start, range.start + Math.min(range.length, localTravel), MILL_PASS_DEFAULT);
  }

  return ops;
}

/** What the drill/mill frame should show. Later frames diff this list. */
function collectMillOps(
  options: CamCanvasDrawOptions,
  pathIndex: EngravePathIndex,
  clampedTravel: number,
): MillOp[] {
  const holeJob = isHoleJobChains(options.chains);
  const cutDist = options.simCutDistMm;
  const loopMm = options.simLoopLengthMm;
  const totalCut = options.simTotalCutMm;
  const outlineMultiPass =
    !holeJob &&
    cutDist != null &&
    loopMm != null &&
    totalCut != null &&
    loopMm > 1e-6 &&
    totalCut > loopMm * 1.02;

  if (holeJob) {
    return collectHoleOps(options, pathIndex, clampedTravel);
  }

  const ops: MillOp[] = [];
  if (outlineMultiPass) {
    const pass = loopPassProgress(cutDist, totalCut, loopMm, pathIndex.totalLength);
    for (let i = 0; i < pass.completedPasses; i += 1) {
      pushMillStroke(ops, 0, pathIndex.totalLength, i);
    }
    pushMillStroke(ops, 0, pass.traveledInPass, pass.completedPasses);
    return ops;
  }

  options.chains.forEach((chain, chainIndex) => {
    if (chain.kind === "path" || chain.points.length < 3) {
      return;
    }
    ops.push({ kind: "bore", chainIndex });
  });
  pushMillStroke(ops, 0, clampedTravel, MILL_PASS_DEFAULT);
  return ops;
}

function millOpsEqual(a: MillOp, b: MillOp): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  if (a.kind === "bore" && b.kind === "bore") {
    return a.chainIndex === b.chainIndex;
  }
  if (a.kind === "stroke" && b.kind === "stroke") {
    return a.pass === b.pass && Math.abs(a.start - b.start) < 1e-6 && Math.abs(a.end - b.end) < 1e-6;
  }
  return false;
}

function sameMillStroke(a: MillOp, b: MillOp): boolean {
  return (
    a.kind === "stroke" &&
    b.kind === "stroke" &&
    a.pass === b.pass &&
    Math.abs(a.start - b.start) < 1e-6
  );
}

function millStrokeLength(ops: MillOp[]): number {
  let length = 0;
  for (const op of ops) {
    if (op.kind === "stroke") {
      length += Math.max(0, op.end - op.start);
    }
  }
  return length;
}

function millBoreCount(ops: MillOp[]): number {
  let count = 0;
  for (const op of ops) {
    if (op.kind === "bore") {
      count += 1;
    }
  }
  return count;
}

function screenPxToSource(options: CamCanvasDrawOptions, px: number): number {
  const viewW = options.viewBox[2];
  const boardW = options.boardWidthPx;
  const scale = options.totalScale || 1;
  if (!(viewW > 0) || !(boardW > 0) || !(scale > 0)) {
    return 0;
  }
  return (px / scale) * (viewW / boardW);
}

function paintMillStroke(
  ctx: CanvasRenderingContext2D,
  options: CamCanvasDrawOptions,
  pathIndex: EngravePathIndex,
  start: number,
  end: number,
  pass: number,
  hint: number,
  eraseWidth?: number,
): number {
  return drawMillRangeScreen(
    ctx,
    options,
    pathIndex,
    start,
    end,
    hint,
    pass < 0 ? undefined : millPassStyle(pass),
    eraseWidth,
  );
}

function paintMillOps(
  ctx: CanvasRenderingContext2D,
  options: CamCanvasDrawOptions,
  pathIndex: EngravePathIndex,
  ops: MillOp[],
  hint: number,
): number {
  let next = hint;
  for (const op of ops) {
    if (op.kind === "bore") {
      const chain = options.chains[op.chainIndex];
      if (chain) {
        fillHoleScreen(ctx, chain, options);
      }
      continue;
    }
    const useHint = op.start <= 1e-6 ? 0 : next;
    next = paintMillStroke(ctx, options, pathIndex, op.start, op.end, op.pass, useHint);
  }
  return next;
}

function repaintMillTrail(
  ctx: CanvasRenderingContext2D,
  state: SimMillState,
  options: CamCanvasDrawOptions,
  pathIndex: EngravePathIndex,
  desired: MillOp[],
): void {
  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, state.cssWidth, state.cssHeight);
  state.segmentHint = paintMillOps(ctx, options, pathIndex, desired, 0);
  state.ops = desired;
}

function millFingerprint(
  options: CamCanvasDrawOptions,
  cssWidth: number,
  cssHeight: number,
  dpr: number,
): string {
  return [
    options.boardWidthPx,
    options.boardHeightPx,
    cssWidth,
    cssHeight,
    dpr,
    options.spotDiameterSource,
    options.toolDiameterSource ?? 0,
    options.totalScale,
    options.cssScale ?? 0,
    options.pan.x,
    options.pan.y,
    options.viewMode,
    options.flipHorizontal ? 1 : 0,
    options.viewBox.join(","),
    options.chains.length,
  ].join("|");
}

function ensureMillTrail(
  displayCanvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  options: CamCanvasDrawOptions,
  pathIndex: EngravePathIndex,
): SimMillState | null {
  const existing = simMillState.get(displayCanvas);
  const accCanvas = existing?.accCanvas ?? document.createElement("canvas");
  const bound = bindDisplayCanvas(accCanvas, cssWidth, cssHeight);
  if (!bound) {
    return null;
  }

  const fingerprint = millFingerprint(options, cssWidth, cssHeight, bound.dpr);
  if (
    existing &&
    existing.fingerprint === fingerprint &&
    existing.pathIndex === pathIndex &&
    existing.cssWidth === cssWidth &&
    existing.cssHeight === cssHeight &&
    existing.dpr === bound.dpr
  ) {
    return existing;
  }

  bound.ctx.clearRect(0, 0, cssWidth, cssHeight);
  const state: SimMillState = {
    accCanvas,
    fingerprint,
    cssWidth,
    cssHeight,
    dpr: bound.dpr,
    ops: [],
    pathIndex,
    segmentHint: 0,
  };
  simMillState.set(displayCanvas, state);
  return state;
}

function clearMillTrail(displayCanvas: HTMLCanvasElement): void {
  const state = simMillState.get(displayCanvas);
  if (!state) {
    return;
  }
  const ctx = state.accCanvas.getContext("2d");
  if (ctx) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, state.accCanvas.width, state.accCanvas.height);
  }
  state.ops = [];
  state.segmentHint = 0;
}

/**
 * Keep the painted drill/mill trail. Forward playback appends the new length.
 * A short rewind lifts the abandoned length; a long jump repaints the shorter prefix.
 */
function syncMillTrail(
  ctx: CanvasRenderingContext2D,
  state: SimMillState,
  options: CamCanvasDrawOptions,
  pathIndex: EngravePathIndex,
  desired: MillOp[],
): void {
  const prev = state.ops;
  let shared = 0;
  const limit = Math.min(prev.length, desired.length);
  while (shared < limit && millOpsEqual(prev[shared], desired[shared])) {
    shared += 1;
  }

  const prevLeft = prev.length - shared;
  const desiredLeft = desired.length - shared;
  if (prevLeft === 0 && desiredLeft === 0) {
    return;
  }

  if (prevLeft === 0) {
    state.segmentHint = paintMillOps(ctx, options, pathIndex, desired.slice(shared), state.segmentHint);
    state.ops = desired;
    return;
  }

  const prevFrontier = prev[shared];
  const nextFrontier = desired[shared];
  if (
    prevLeft === 1 &&
    nextFrontier &&
    sameMillStroke(prevFrontier, nextFrontier) &&
    nextFrontier.kind === "stroke" &&
    prevFrontier.kind === "stroke" &&
    nextFrontier.end >= prevFrontier.end - 1e-6
  ) {
    if (nextFrontier.end > prevFrontier.end + 1e-6) {
      state.segmentHint = paintMillStroke(
        ctx,
        options,
        pathIndex,
        prevFrontier.end,
        nextFrontier.end,
        nextFrontier.pass,
        state.segmentHint,
      );
    }
    if (desired.length > shared + 1) {
      state.segmentHint = paintMillOps(
        ctx,
        options,
        pathIndex,
        desired.slice(shared + 1),
        state.segmentHint,
      );
    }
    state.ops = desired;
    return;
  }

  const shortened =
    nextFrontier != null &&
    sameMillStroke(prevFrontier, nextFrontier) &&
    nextFrontier.kind === "stroke" &&
    prevFrontier.kind === "stroke" &&
    nextFrontier.end <= prevFrontier.end + 1e-6;
  const trailingOnly = desired.length === shared || (shortened && desired.length === shared + 1);
  if (!trailingOnly) {
    repaintMillTrail(ctx, state, options, pathIndex, desired);
    return;
  }

  const removed: MillOp[] = [];
  if (shortened && nextFrontier.kind === "stroke" && prevFrontier.kind === "stroke") {
    if (prevFrontier.end > nextFrontier.end + 1e-6) {
      removed.push({
        kind: "stroke",
        start: nextFrontier.end,
        end: prevFrontier.end,
        pass: nextFrontier.pass,
      });
    }
    for (let index = shared + 1; index < prev.length; index += 1) {
      removed.push(prev[index]);
    }
  } else {
    for (let index = shared; index < prev.length; index += 1) {
      removed.push(prev[index]);
    }
  }

  const removedStrokes = millStrokeLength(removed);
  const keptStrokes = millStrokeLength(desired);
  const removedBores = millBoreCount(removed);
  const keptBores = millBoreCount(desired);
  if (
    (keptStrokes > 1e-6 && removedStrokes >= keptStrokes) ||
    (removedStrokes <= 1e-9 && removedBores > keptBores)
  ) {
    repaintMillTrail(ctx, state, options, pathIndex, desired);
    return;
  }

  const eraseWidth = millBandWidthScreen(options).bandPx + 2;
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  for (const op of removed) {
    if (op.kind === "stroke") {
      paintMillStroke(ctx, options, pathIndex, op.start, op.end, op.pass, 0, eraseWidth);
    } else {
      const chain = options.chains[op.chainIndex];
      if (chain) {
        fillHoleScreen(ctx, chain, options, true);
      }
    }
  }

  ctx.globalCompositeOperation = "destination-over";
  if (shortened && nextFrontier.kind === "stroke" && nextFrontier.end > nextFrontier.start + 1e-9) {
    const repair = screenPxToSource(options, eraseWidth);
    paintMillStroke(
      ctx,
      options,
      pathIndex,
      Math.max(nextFrontier.start, nextFrontier.end - repair),
      nextFrontier.end,
      nextFrontier.pass,
      0,
    );
  }

  const erasedSpans = removed.filter((op): op is MillStrokeOp => op.kind === "stroke");
  const lower: MillStrokeOp[] = [];
  for (let index = 0; index < shared; index += 1) {
    const op = desired[index];
    if (op.kind === "stroke") {
      lower.push(op);
    }
  }
  for (let index = lower.length - 1; index >= 0; index -= 1) {
    const stroke = lower[index];
    for (const span of erasedSpans) {
      const from = Math.max(stroke.start, span.start);
      const to = Math.min(stroke.end, span.end);
      if (to > from + 1e-9) {
        paintMillStroke(ctx, options, pathIndex, from, to, stroke.pass, 0);
      }
    }
  }

  const ranges = buildEngraveChainRanges(options.chains);
  for (const op of desired) {
    if (op.kind !== "bore") {
      continue;
    }
    const range = ranges.find((item) => item.chainIndex === op.chainIndex);
    if (!range) {
      continue;
    }
    const punched = erasedSpans.some((span) => range.end > span.start + 1e-9 && range.start < span.end - 1e-9);
    if (!punched) {
      continue;
    }
    const chain = options.chains[op.chainIndex];
    if (chain) {
      fillHoleScreen(ctx, chain, options);
    }
  }
  ctx.restore();
  state.ops = desired;
}

function drawMillSimulation(
  displayCanvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  options: CamCanvasDrawOptions,
  pathIndex: EngravePathIndex,
  clampedTravel: number,
  showLaserHead: boolean,
): void {
  const state = ensureMillTrail(displayCanvas, cssWidth, cssHeight, options, pathIndex);
  const accCtx = state?.accCanvas.getContext("2d") ?? null;
  if (!state || !accCtx) {
    return;
  }

  accCtx.save();
  accCtx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  accCtx.globalCompositeOperation = "source-over";
  syncMillTrail(accCtx, state, options, pathIndex, collectMillOps(options, pathIndex, clampedTravel));
  accCtx.restore();

  const ctx = prepareDisplayCanvas(displayCanvas, cssWidth, cssHeight);
  if (!ctx) {
    return;
  }

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(state.accCanvas, 0, 0);
  ctx.restore();

  if (showLaserHead) {
    const head = options.headOverride ?? pointAtDistance(pathIndex, clampedTravel);
    if (head) {
      drawLaserHead(ctx, head, options, spotLineWidthScreen(options));
    }
  }
}

/** Incremental simulation frame — appends burn in board space, composites with pan/zoom. */
export function drawCamSimulationFrame(
  displayCanvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  options: CamCanvasDrawOptions,
  pathIndex: EngravePathIndex,
  traveled: number,
  showLaserHead: boolean,
): void {
  if (pathIndex.segments.length === 0) {
    return;
  }

  const clampedTravel = Math.max(0, Math.min(traveled, pathIndex.totalLength));

  // Mill / drill stays in screen space so outline cuts outside the board are not
  // clipped. The trail itself is kept: a frame only appends or lifts the difference.
  if (options.drillMode) {
    drawMillSimulation(
      displayCanvas,
      cssWidth,
      cssHeight,
      options,
      pathIndex,
      clampedTravel,
      showLaserHead,
    );
    return;
  }

  const state = ensureAccCanvas(displayCanvas, options, pathIndex);
  const accCtx = state.accCanvas.getContext("2d");
  if (!accCtx) {
    return;
  }

  if (clampedTravel < state.lastTraveled - 1e-6) {
    const drop = state.lastTraveled - clampedTravel;
    // A short rewind lifts only the abandoned length off the trail that is
    // already painted. Jumping back past the halfway point still clears,
    // because repainting the shorter prefix is less work than erasing the rest.
    if (clampedTravel <= 1e-6 || drop >= clampedTravel) {
      accCtx.clearRect(0, 0, state.accCanvas.width, state.accCanvas.height);
      state.segmentHint =
        clampedTravel <= 1e-6
          ? 0
          : drawBurnRangeBoard(accCtx, options, pathIndex, 0, clampedTravel, 0);
    } else {
      const lineWidth = spotLineWidthBoard(options);
      accCtx.save();
      accCtx.globalCompositeOperation = "destination-out";
      drawBurnRangeBoard(accCtx, options, pathIndex, clampedTravel, state.lastTraveled, state.segmentHint, {
        style: "#000",
        lineWidth: lineWidth + 2,
      });
      accCtx.globalCompositeOperation = "destination-over";
      const repair = burnWidthSource(options, lineWidth + 2);
      state.segmentHint = drawBurnRangeBoard(
        accCtx,
        options,
        pathIndex,
        Math.max(0, clampedTravel - repair),
        clampedTravel,
        0,
      );
      accCtx.restore();
    }
    state.lastTraveled = clampedTravel;
  } else if (clampedTravel > state.lastTraveled + 1e-6) {
    state.segmentHint = drawBurnRangeBoard(
      accCtx,
      options,
      pathIndex,
      state.lastTraveled,
      clampedTravel,
      state.segmentHint,
    );
    state.lastTraveled = clampedTravel;
  }

  const ctx = prepareDisplayCanvas(displayCanvas, cssWidth, cssHeight);
  if (!ctx) {
    return;
  }

  ctx.save();
  applyCamBoardTransform(ctx, options);
  ctx.drawImage(state.accCanvas, 0, 0, options.boardWidthPx, options.boardHeightPx);
  ctx.restore();

  if (showLaserHead) {
    const head =
      options.headOverride ??
      pointAtDistance(pathIndex, clampedTravel);
    if (head) {
      drawLaserHead(ctx, head, options, spotLineWidthScreen(options));
    }
  }
}

interface HeadMarkerOptions {
  viewBox: [number, number, number, number];
  boardWidthPx: number;
  boardHeightPx: number;
  viewMode: BoardViewMode;
  flipHorizontal: boolean;
  pan: { x: number; y: number };
  totalScale: number;
  /** CSS scale of the board content wrapper (for screen-stable strokes). */
  cssScale?: number;
  /** Mill tool diameter in display (source) units — true-scale cutter on the head marker. */
  toolDiameterSource?: number;
}

interface MachineOverlayParams {
  /** Bed bounds rect in display (source) coords: [minX, minY, maxX, maxY]. */
  workArea?: [number, number, number, number] | null;
  /** Work origin (zero) in display coords. */
  workZero?: [number, number] | null;
  /** Toolhead position in display coords. */
  head?: [number, number] | null;
}

/**
 * Machine overlay: bed (fill/slots/outline) and/or work-zero + toolhead.
 * Bed is painted on a stage layer *under* the board; markers stay on top.
 */
export function drawMachineOverlay(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  options: HeadMarkerOptions,
  params: MachineOverlayParams,
  layers: "bed" | "markers" | "all" = "all",
): void {
  const ctx = prepareDisplayCanvas(canvas, cssWidth, cssHeight);
  if (!ctx) {
    return;
  }

  const drawBed = layers === "bed" || layers === "all";
  const drawMarkers = layers === "markers" || layers === "all";

  const toScreen = (x: number, y: number): [number, number] =>
    sourceToScreen(
      x,
      y,
      options.viewBox,
      options.boardWidthPx,
      options.boardHeightPx,
      options.viewMode,
      options.flipHorizontal,
      options.pan,
      options.totalScale,
    );

  if (drawBed && params.workArea) {
    const [minX, minY, maxX, maxY] = params.workArea;
    const [x0, y0] = toScreen(minX, minY);
    const [x1, y1] = toScreen(maxX, maxY);
    const left = Math.min(x0, x1);
    const top = Math.min(y0, y1);
    const width = Math.abs(x1 - x0);
    const height = Math.abs(y1 - y0);
    const strokePx = screenStablePx(2.25, options.cssScale);
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, width, height);
    ctx.clip();

    ctx.fillStyle = WORK_AREA_FILL_RGBA;
    ctx.fillRect(left, top, width, height);

    // Schematic mill T-slots along the long axis of the bed.
    const alongX = width >= height;
    const span = alongX ? height : width;
    const slotCount = Math.max(4, Math.min(8, Math.round(span / screenStablePx(28, options.cssScale))));
    const pitch = span / (slotCount + 1);
    const slotW = Math.max(screenStablePx(2.5, options.cssScale), pitch * 0.12);
    const lipW = slotW * 2.4;
    for (let i = 1; i <= slotCount; i += 1) {
      const c = pitch * i;
      if (alongX) {
        const cy = top + c;
        ctx.fillStyle = WORK_AREA_SLOT_LIP_RGBA;
        ctx.fillRect(left, cy - lipW / 2, width, lipW);
        ctx.fillStyle = WORK_AREA_SLOT_RGBA;
        ctx.fillRect(left, cy - slotW / 2, width, slotW);
      } else {
        const cx = left + c;
        ctx.fillStyle = WORK_AREA_SLOT_LIP_RGBA;
        ctx.fillRect(cx - lipW / 2, top, lipW, height);
        ctx.fillStyle = WORK_AREA_SLOT_RGBA;
        ctx.fillRect(cx - slotW / 2, top, slotW, height);
      }
    }

    ctx.restore();

    ctx.save();
    ctx.strokeStyle = WORK_AREA_RGBA;
    ctx.lineWidth = strokePx;
    ctx.setLineDash([]);
    ctx.strokeRect(left, top, width, height);
    // Corner ticks — mill-table cue without cluttering the interior.
    const tick = Math.min(screenStablePx(10, options.cssScale), Math.min(width, height) * 0.08);
    ctx.beginPath();
    ctx.moveTo(left, top + tick);
    ctx.lineTo(left, top);
    ctx.lineTo(left + tick, top);
    ctx.moveTo(left + width - tick, top);
    ctx.lineTo(left + width, top);
    ctx.lineTo(left + width, top + tick);
    ctx.moveTo(left + width, top + height - tick);
    ctx.lineTo(left + width, top + height);
    ctx.lineTo(left + width - tick, top + height);
    ctx.moveTo(left + tick, top + height);
    ctx.lineTo(left, top + height);
    ctx.lineTo(left, top + height - tick);
    ctx.stroke();
    ctx.restore();
  }

  if (drawMarkers && params.workZero) {
    const [zx, zy] = toScreen(params.workZero[0], params.workZero[1]);
    const arm = screenStablePx(7, options.cssScale);
    ctx.strokeStyle = WORK_ZERO_RGBA;
    ctx.lineWidth = screenStablePx(1.75, options.cssScale);
    ctx.beginPath();
    ctx.moveTo(zx - arm, zy);
    ctx.lineTo(zx + arm, zy);
    ctx.moveTo(zx, zy - arm);
    ctx.lineTo(zx, zy + arm);
    ctx.stroke();
  }

  if (drawMarkers && params.head) {
    const [hx, hy] = toScreen(params.head[0], params.head[1]);
    const millR = toolRadiusScreenPx(
      options.toolDiameterSource,
      options.viewBox,
      options.boardWidthPx,
      options.totalScale,
    );
    paintHeadGlyph(ctx, hx, hy, options.cssScale, millR);
  }
}

interface OverlayPathChunk {
  path: Path2D;
  cap: CanvasLineCap;
}

interface OverlayPathCache {
  chains: EngraveChain[];
  mesh: CamMesh | null;
  key: string;
  chunks: OverlayPathChunk[];
}

/** Keep each stroked path under the size where WebKit drops the draw. */
const OVERLAY_POINTS_PER_PATH = 80_000;

let overlayPathCache: OverlayPathCache | null = null;

interface DrillOverlayCache {
  chains: EngraveChain[];
  key: string;
  bores: Path2D[];
  routes: Path2D[];
}

let drillOverlayCache: DrillOverlayCache | null = null;

function overlayGeometryKey(options: CamCanvasDrawOptions): string {
  const [x, y, w, h] = options.viewBox;
  return [options.boardWidthPx, options.boardHeightPx, x, y, w, h].join("|");
}

/** Board-pixel transform. Flip is CSS on the stage content, not here. */
function applyCamBoardTransform(ctx: CanvasRenderingContext2D, options: CamCanvasDrawOptions): void {
  const dpr = ctx.getTransform().a || 1;
  const scale = options.totalScale || 1;
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * options.pan.x, dpr * options.pan.y);
}

/** Board-pixel paths. Pan and zoom reuse them through the canvas transform. */
function overlayPaths(options: CamCanvasDrawOptions): OverlayPathChunk[] {
  const key = overlayGeometryKey(options);
  const mesh = options.mesh ?? null;
  if (
    overlayPathCache &&
    overlayPathCache.mesh === mesh &&
    overlayPathCache.chains === options.chains &&
    overlayPathCache.key === key
  ) {
    return overlayPathCache.chunks;
  }

  const chunks = mesh && (mesh.segments.length > 0 || mesh.ringLengths.length > 0)
    ? overlayChunksFromMesh(mesh, options)
    : overlayChunksFromChains(options);
  overlayPathCache = { chains: options.chains, mesh, key, chunks };
  return chunks;
}

/** Drill discs and mill routes in board pixels. Stroke width is applied when they are drawn. */
function retainedDrillPaths(options: CamCanvasDrawOptions): DrillOverlayCache {
  const key = overlayGeometryKey(options);
  if (
    drillOverlayCache &&
    drillOverlayCache.chains === options.chains &&
    drillOverlayCache.key === key
  ) {
    return drillOverlayCache;
  }

  const bores: Path2D[] = [];
  const routes: Path2D[] = [];
  let bore = new Path2D();
  let borePoints = 0;
  const flushBore = () => {
    if (borePoints === 0) {
      return;
    }
    bores.push(bore);
    bore = new Path2D();
    borePoints = 0;
  };

  for (const chain of options.chains) {
    const { points } = chain;
    if (points.length < 2) {
      continue;
    }
    if (chain.kind === "path") {
      const route = new Path2D();
      for (let i = 0; i < points.length; i += 1) {
        pushBoardPoint(route, points[i][0], points[i][1], i, options);
      }
      routes.push(route);
      continue;
    }
    if (borePoints > 0 && borePoints + points.length > OVERLAY_POINTS_PER_PATH) {
      flushBore();
    }
    for (let i = 0; i < points.length; i += 1) {
      pushBoardPoint(bore, points[i][0], points[i][1], i, options);
    }
    bore.closePath();
    borePoints += points.length;
  }
  flushBore();

  drillOverlayCache = { chains: options.chains, key, bores, routes };
  return drillOverlayCache;
}

function pushBoardPoint(
  path: Path2D,
  x: number,
  y: number,
  index: number,
  options: CamCanvasDrawOptions,
): void {
  const [bx, by] = projectTopBoardPx(
    x,
    y,
    options.viewBox,
    options.boardWidthPx,
    options.boardHeightPx,
  );
  if (index === 0) {
    path.moveTo(bx, by);
  } else {
    path.lineTo(bx, by);
  }
}

function overlayChunksFromMesh(mesh: CamMesh, options: CamCanvasDrawOptions): OverlayPathChunk[] {
  const chunks: OverlayPathChunk[] = [];
  const segmentCount = Math.floor(mesh.segments.length / 4);
  let path = new Path2D();
  let pointsInPath = 0;
  let open = false;
  const flush = () => {
    if (!open) {
      return;
    }
    chunks.push({ path, cap: "round" });
    path = new Path2D();
    pointsInPath = 0;
    open = false;
  };

  for (let i = 0; i < segmentCount; i += 1) {
    if (open && pointsInPath + 2 > OVERLAY_POINTS_PER_PATH) {
      flush();
    }
    const base = i * 4;
    pushBoardPoint(path, mesh.segments[base], mesh.segments[base + 1], 0, options);
    pushBoardPoint(path, mesh.segments[base + 2], mesh.segments[base + 3], 1, options);
    pointsInPath += 2;
    open = true;
  }
  flush();

  let cursor = 0;
  for (let ring = 0; ring < mesh.ringLengths.length; ring += 1) {
    const count = mesh.ringLengths[ring];
    if (count < 2) {
      cursor += count * 2;
      continue;
    }
    const ringPath = new Path2D();
    const closed =
      mesh.ringCoords[cursor] === mesh.ringCoords[cursor + (count - 1) * 2] &&
      mesh.ringCoords[cursor + 1] === mesh.ringCoords[cursor + (count - 1) * 2 + 1];
    const drawCount = closed ? count - 1 : count;
    for (let i = 0; i < drawCount; i += 1) {
      pushBoardPoint(ringPath, mesh.ringCoords[cursor + i * 2], mesh.ringCoords[cursor + i * 2 + 1], i, options);
    }
    if (closed) {
      ringPath.closePath();
    }
    chunks.push({ path: ringPath, cap: closed ? "butt" : "round" });
    cursor += count * 2;
  }
  return chunks;
}

function overlayChunksFromChains(options: CamCanvasDrawOptions): OverlayPathChunk[] {
  const chunks: OverlayPathChunk[] = [];
  let path = new Path2D();
  let cap: CanvasLineCap = "round";
  let pointsInPath = 0;
  let open = false;

  const flush = () => {
    if (!open) {
      return;
    }
    chunks.push({ path, cap });
    path = new Path2D();
    pointsInPath = 0;
    open = false;
  };

  for (const chain of options.chains) {
    const { points } = chain;
    if (points.length < 2) {
      continue;
    }
    const closed = isClosedRing(points);
    const nextCap: CanvasLineCap = closed ? "butt" : "round";
    const count = closed ? points.length - 1 : points.length;
    if (open && (nextCap !== cap || pointsInPath + count > OVERLAY_POINTS_PER_PATH)) {
      flush();
    }
    cap = nextCap;
    for (let i = 0; i < count; i += 1) {
      const [bx, by] = projectTopBoardPx(
        points[i][0],
        points[i][1],
        options.viewBox,
        options.boardWidthPx,
        options.boardHeightPx,
      );
      if (i === 0) {
        path.moveTo(bx, by);
      } else {
        path.lineTo(bx, by);
      }
    }
    if (closed) {
      path.closePath();
    }
    pointsInPath += count;
    open = true;
  }
  flush();
  return chunks;
}

/** CAM toolpath overlay in screen pixels — stable at every zoom level. */
export function drawCamOverlay(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  options: CamCanvasDrawOptions,
): void {
  if (options.chains.length === 0) {
    return;
  }

  const ctx = prepareDisplayCanvas(canvas, cssWidth, cssHeight);
  if (!ctx) {
    return;
  }

  if (options.drillMode) {
    const retained = retainedDrillPaths(options);
    const scale = options.totalScale || 1;
    applyCamBoardTransform(ctx, options);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    if (retained.bores.length > 0) {
      ctx.fillStyle = CAM_DRILL_FILL_RGBA;
      ctx.strokeStyle = CAM_DRILL_RING_RGBA;
      ctx.lineWidth = screenStablePx(MIN_OVERLAY_STROKE_PX, options.cssScale) / scale;
      for (const path of retained.bores) {
        ctx.fill(path);
        ctx.stroke(path);
      }
    }

    if (retained.routes.length > 0) {
      const viewBoxWidth = options.viewBox[2];
      const toolSource = options.toolDiameterSource ?? 0;
      const axisPx = screenStablePx(1.35, options.cssScale) / scale;
      const dash = screenStablePx(5, options.cssScale) / scale;
      const gap = screenStablePx(4, options.cssScale) / scale;
      const toolBandPx =
        viewBoxWidth > 0
          ? Math.max((toolSource / viewBoxWidth) * options.boardWidthPx, axisPx * 4)
          : axisPx * 4;
      ctx.strokeStyle = CAM_MILL_PATH_RGBA;
      ctx.lineWidth = toolBandPx;
      ctx.setLineDash([]);
      for (const path of retained.routes) {
        ctx.stroke(path);
      }
      ctx.strokeStyle = CAM_MILL_CENTER_RGBA;
      ctx.lineWidth = axisPx;
      ctx.setLineDash([dash, gap]);
      for (const path of retained.routes) {
        ctx.stroke(path);
      }
      ctx.setLineDash([]);
    }
    return;
  }

  const chunks = overlayPaths(options);
  if (chunks.length === 0) {
    return;
  }

  applyCamBoardTransform(ctx, options);
  ctx.lineJoin = "round";
  ctx.strokeStyle = CAM_BURN_RGBA;
  ctx.lineWidth = spotLineWidthBoard(options);
  for (const chunk of chunks) {
    ctx.lineCap = chunk.cap;
    ctx.stroke(chunk.path);
  }
}

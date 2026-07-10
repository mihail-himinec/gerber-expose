import type { EngraveChain } from "../cam/serpentine";

import {
  forEachEngraveRange,
  pointAtDistance,
  type EngravePathIndex,
} from "./camEngravePath";
import type { BoardViewMode } from "./viewMode";

const MIN_STROKE_PX = 1.25;
const MIN_OVERLAY_STROKE_PX = 2.25;
export const CAM_BURN_RGBA = "rgba(255, 68, 102, 0.38)";
/** Drilled hole preview: a dark bore fill ringed with the machine accent. */
const CAM_DRILL_FILL_RGBA = "rgba(18, 22, 30, 0.55)";
const CAM_DRILL_RING_RGBA = "rgba(110, 210, 255, 1)";
/** Swept-tool band for helical circle-milling toolpaths. */
const CAM_MILL_PATH_RGBA = "rgba(86, 210, 255, 0.32)";
/** Tool-center axis (not a second outline) — kept thin/dashed so the halo reads as the cutter. */
const CAM_MILL_CENTER_RGBA = "rgba(210, 240, 255, 0.9)";
const WORK_AREA_FILL_RGBA = "rgba(120, 180, 255, 0.04)";
const WORK_AREA_RGBA = "rgba(140, 190, 255, 0.72)";
const WORK_ZERO_RGBA = "rgba(100, 205, 255, 0.9)";

export interface CamCanvasDrawOptions {
  chains: EngraveChain[];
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

function mirrorBottomX(x: number, viewBox: [number, number, number, number]): number {
  const [vbX, , vbW] = viewBox;
  return vbX + vbW - (x - vbX);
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
  const sourceX = viewMode === "bottom" ? mirrorBottomX(x, viewBox) : x;
  let boardPxX = ((sourceX - viewBox[0]) / viewBox[2]) * boardWidthPx;
  const boardPxY = ((y - viewBox[1]) / viewBox[3]) * boardHeightPx;

  if (flipHorizontal) {
    boardPxX = boardWidthPx - boardPxX;
  }

  return [boardPxX, boardPxY];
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

function prepareDisplayCanvas(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
): CanvasRenderingContext2D | null {
  if (cssWidth <= 0 || cssHeight <= 0) {
    return null;
  }

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pixelWidth = Math.round(cssWidth * dpr);
  const pixelHeight = Math.round(cssHeight * dpr);

  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return null;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssWidth, cssHeight);
  return ctx;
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
    options.viewMode,
    options.flipHorizontal ? 1 : 0,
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
): void {
  const [x0, y0] = sourceToBoardPx(
    from[0],
    from[1],
    options.viewBox,
    options.boardWidthPx,
    options.boardHeightPx,
    options.viewMode,
    options.flipHorizontal,
  );
  const [x1, y1] = sourceToBoardPx(
    to[0],
    to[1],
    options.viewBox,
    options.boardWidthPx,
    options.boardHeightPx,
    options.viewMode,
    options.flipHorizontal,
  );

  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.lineCap = lineCap;
  ctx.lineJoin = "round";
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = CAM_BURN_RGBA;
  ctx.stroke();
}

function drawBurnRangeBoard(
  ctx: CanvasRenderingContext2D,
  options: CamCanvasDrawOptions,
  pathIndex: EngravePathIndex,
  startDistance: number,
  endDistance: number,
  startHint: number,
): number {
  const lineWidth = spotLineWidthBoard(options);
  return forEachEngraveRange(pathIndex, startDistance, endDistance, startHint, (from, to, lineCap) => {
    strokeBoardSegment(ctx, from, to, options, lineCap, lineWidth);
  });
}

function strokeScreenSegment(
  ctx: CanvasRenderingContext2D,
  from: [number, number],
  to: [number, number],
  options: CamCanvasDrawOptions,
  lineCap: CanvasLineCap,
  lineWidth: number,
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

  ctx.beginPath();
  ctx.moveTo(sx0, sy0);
  ctx.lineTo(sx1, sy1);
  ctx.lineCap = lineCap;
  ctx.lineJoin = "round";
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = CAM_BURN_RGBA;
  ctx.stroke();
}

function strokeChainScreen(
  ctx: CanvasRenderingContext2D,
  chain: EngraveChain,
  options: CamCanvasDrawOptions,
  lineWidth: number,
): void {
  const { points } = chain;
  if (points.length < 2) {
    return;
  }

  const closed = isClosedRing(points);
  const count = closed ? points.length - 1 : points.length;
  const lineCap = closed ? "butt" : "round";

  for (let i = 1; i < count; i += 1) {
    strokeScreenSegment(ctx, points[i - 1], points[i], options, lineCap, lineWidth);
  }

  if (closed) {
    strokeScreenSegment(ctx, points[count - 1], points[0], options, lineCap, lineWidth);
  }
}

/** Fill a closed chain as a drilled bore (disc + ring) in screen pixels. */
function fillHoleScreen(
  ctx: CanvasRenderingContext2D,
  chain: EngraveChain,
  options: CamCanvasDrawOptions,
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

  ctx.fillStyle = CAM_DRILL_FILL_RGBA;
  ctx.fill();
  ctx.strokeStyle = CAM_DRILL_RING_RGBA;
  ctx.lineWidth = screenStablePx(MIN_OVERLAY_STROKE_PX, options.cssScale);
  ctx.stroke();
}

/**
 * Stroke a milling tool-center path (kind=path). The wide translucent band is
 * the material swept by the tool (its diameter); a thin line marks the center
 * trajectory the postprocessor actually drives.
 */
function strokeMillPathScreen(
  ctx: CanvasRenderingContext2D,
  chain: EngraveChain,
  options: CamCanvasDrawOptions,
): void {
  const { points } = chain;
  if (points.length < 2) {
    return;
  }

  const trace = () => {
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
  };

  const viewBoxWidth = options.viewBox[2];
  const toolSource = options.toolDiameterSource ?? 0;
  const axisPx = screenStablePx(1.35, options.cssScale);
  const dash = screenStablePx(5, options.cssScale);
  const gap = screenStablePx(4, options.cssScale);
  const toolBandPx =
    viewBoxWidth > 0
      ? Math.max(
          (toolSource / viewBoxWidth) * options.boardWidthPx * options.totalScale,
          axisPx * 4,
        )
      : axisPx * 4;

  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  // Cutter body (diameter) swept along the path.
  trace();
  ctx.strokeStyle = CAM_MILL_PATH_RGBA;
  ctx.lineWidth = toolBandPx;
  ctx.setLineDash([]);
  ctx.stroke();

  // Tool-center axis the machine actually follows.
  trace();
  ctx.strokeStyle = CAM_MILL_CENTER_RGBA;
  ctx.lineWidth = axisPx;
  ctx.setLineDash([dash, gap]);
  ctx.stroke();
  ctx.setLineDash([]);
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
}

function strokeMillSegmentScreen(
  ctx: CanvasRenderingContext2D,
  from: [number, number],
  to: [number, number],
  options: CamCanvasDrawOptions,
  bandPx: number,
  centerPx: number,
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

  ctx.beginPath();
  ctx.moveTo(sx0, sy0);
  ctx.lineTo(sx1, sy1);
  ctx.strokeStyle = CAM_MILL_PATH_RGBA;
  ctx.lineWidth = bandPx;
  ctx.setLineDash([]);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(sx0, sy0);
  ctx.lineTo(sx1, sy1);
  ctx.strokeStyle = CAM_MILL_CENTER_RGBA;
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
): number {
  const { bandPx, centerPx } = millBandWidthScreen(options);
  return forEachEngraveRange(pathIndex, startDistance, endDistance, startHint, (from, to) => {
    strokeMillSegmentScreen(ctx, from, to, options, bandPx, centerPx);
  });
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

  // Mill / drill overlay lives in screen space so outward outline cuts (outside the
  // board viewBox) are not clipped by the board-sized canvas.
  if (options.drillMode) {
    const ctx = prepareDisplayCanvas(displayCanvas, cssWidth, cssHeight);
    if (!ctx) {
      return;
    }

    for (const chain of options.chains) {
      if (chain.kind === "path") {
        continue;
      }
      fillHoleScreen(ctx, chain, options);
    }
    drawMillRangeScreen(ctx, options, pathIndex, 0, clampedTravel, 0);

    if (showLaserHead) {
      const head = options.headOverride ?? pointAtDistance(pathIndex, clampedTravel);
      if (head) {
        drawLaserHead(ctx, head, options, spotLineWidthScreen(options));
      }
    }
    return;
  }

  const state = ensureAccCanvas(displayCanvas, options, pathIndex);
  const accCtx = state.accCanvas.getContext("2d");
  if (!accCtx) {
    return;
  }

  if (clampedTravel < state.lastTraveled - 1e-6) {
    accCtx.clearRect(0, 0, state.accCanvas.width, state.accCanvas.height);
    state.segmentHint = drawBurnRangeBoard(accCtx, options, pathIndex, 0, clampedTravel, 0);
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
  ctx.translate(options.pan.x, options.pan.y);
  ctx.scale(options.totalScale, options.totalScale);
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

export interface HeadMarkerOptions {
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

export interface MachineOverlayParams {
  /** Bed bounds rect in display (source) coords: [minX, minY, maxX, maxY]. */
  workArea?: [number, number, number, number] | null;
  /** Work origin (zero) in display coords. */
  workZero?: [number, number] | null;
  /** Toolhead position in display coords. */
  head?: [number, number] | null;
}

/**
 * Machine overlay (own top canvas layer): bed bounds, work origin and the
 * toolhead marker. Cleared and repainted in a single pass so all parts coexist.
 */
export function drawMachineOverlay(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  options: HeadMarkerOptions,
  params: MachineOverlayParams,
): void {
  const ctx = prepareDisplayCanvas(canvas, cssWidth, cssHeight);
  if (!ctx) {
    return;
  }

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

  if (params.workArea) {
    const [minX, minY, maxX, maxY] = params.workArea;
    const [x0, y0] = toScreen(minX, minY);
    const [x1, y1] = toScreen(maxX, maxY);
    const left = Math.min(x0, x1);
    const top = Math.min(y0, y1);
    const width = Math.abs(x1 - x0);
    const height = Math.abs(y1 - y0);
    const strokePx = screenStablePx(1.75, options.cssScale);
    const dash = screenStablePx(6, options.cssScale);
    const gap = screenStablePx(4, options.cssScale);
    ctx.save();
    ctx.fillStyle = WORK_AREA_FILL_RGBA;
    ctx.fillRect(left, top, width, height);
    ctx.strokeStyle = WORK_AREA_RGBA;
    ctx.lineWidth = strokePx;
    ctx.setLineDash([dash, gap]);
    ctx.strokeRect(left, top, width, height);
    ctx.restore();
  }

  if (params.workZero) {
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

  if (params.head) {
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
    for (const chain of options.chains) {
      if (chain.kind === "path") {
        strokeMillPathScreen(ctx, chain, options);
      } else {
        fillHoleScreen(ctx, chain, options);
      }
    }
    return;
  }

  const lineWidth = spotLineWidthScreen(options);
  for (const chain of options.chains) {
    strokeChainScreen(ctx, chain, options, lineWidth);
  }
}

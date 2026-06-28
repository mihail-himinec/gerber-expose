import type { EngraveChain } from "../cam/serpentine";

import {
  forEachEngraveRange,
  pointAtDistance,
  type EngravePathIndex,
} from "./camEngravePath";
import type { BoardViewMode } from "./viewMode";

const MIN_STROKE_PX = 1.25;
export const CAM_BURN_RGBA = "rgba(255, 68, 102, 0.38)";
const LASER_HEAD_RGBA = "rgba(255, 120, 140, 0.95)";

export interface CamCanvasDrawOptions {
  chains: EngraveChain[];
  viewBox: [number, number, number, number];
  boardWidthPx: number;
  boardHeightPx: number;
  spotDiameterSource: number;
  viewMode: BoardViewMode;
  flipHorizontal: boolean;
  pan: { x: number; y: number };
  totalScale: number;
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

function drawLaserHead(
  ctx: CanvasRenderingContext2D,
  point: [number, number],
  options: CamCanvasDrawOptions,
  radius: number,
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

  ctx.beginPath();
  ctx.arc(sx, sy, Math.max(radius * 0.55, 2), 0, Math.PI * 2);
  ctx.fillStyle = LASER_HEAD_RGBA;
  ctx.fill();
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

  const state = ensureAccCanvas(displayCanvas, options, pathIndex);
  const accCtx = state.accCanvas.getContext("2d");
  if (!accCtx) {
    return;
  }

  const clampedTravel = Math.max(0, Math.min(traveled, pathIndex.totalLength));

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
    const head = pointAtDistance(pathIndex, clampedTravel);
    if (head) {
      drawLaserHead(ctx, head, options, spotLineWidthScreen(options));
    }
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

  const lineWidth = spotLineWidthScreen(options);
  for (const chain of options.chains) {
    strokeChainScreen(ctx, chain, options, lineWidth);
  }
}

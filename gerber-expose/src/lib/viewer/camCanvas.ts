import type { EngraveChain } from "../cam/serpentine";
import type { BoardViewMode } from "./viewMode";

const MIN_STROKE_PX = 1.25;
const STROKE_RGBA = "rgba(255, 68, 102, 0.38)";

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
  const sourceX = viewMode === "bottom" ? mirrorBottomX(x, viewBox) : x;
  let boardPxX = ((sourceX - viewBox[0]) / viewBox[2]) * boardWidthPx;
  const boardPxY = ((y - viewBox[1]) / viewBox[3]) * boardHeightPx;

  if (flipHorizontal) {
    boardPxX = boardWidthPx - boardPxX;
  }

  return [pan.x + totalScale * boardPxX, pan.y + totalScale * boardPxY];
}

function strokeChain(
  ctx: CanvasRenderingContext2D,
  chain: EngraveChain,
  options: CamCanvasDrawOptions,
): void {
  const { points } = chain;
  if (points.length < 2) {
    return;
  }

  const closed = isClosedRing(points);
  const count = closed ? points.length - 1 : points.length;
  const [sx0, sy0] = sourceToScreen(
    points[0][0],
    points[0][1],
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

  for (let i = 1; i < count; i += 1) {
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
    ctx.lineTo(sx, sy);
  }

  if (closed) {
    ctx.closePath();
  }

  ctx.stroke();
}

/** CAM toolpath overlay in screen pixels — stable at every zoom level. */
export function drawCamOverlay(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  options: CamCanvasDrawOptions,
): void {
  if (cssWidth <= 0 || cssHeight <= 0 || options.chains.length === 0) {
    return;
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
    return;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssWidth, cssHeight);

  const viewBoxWidth = options.viewBox[2];
  const spotBoardPx =
    viewBoxWidth > 0 ? (options.spotDiameterSource / viewBoxWidth) * options.boardWidthPx : 0;
  const lineWidth = Math.max(spotBoardPx * options.totalScale, MIN_STROKE_PX);

  ctx.strokeStyle = STROKE_RGBA;
  ctx.lineWidth = lineWidth;

  for (const chain of options.chains) {
    const closed = isClosedRing(chain.points);
    ctx.lineCap = closed ? "butt" : "round";
    ctx.lineJoin = closed ? "miter" : "round";
    ctx.miterLimit = 4;
    strokeChain(ctx, chain, options);
  }
}

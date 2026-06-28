import type { EngraveChain } from "../cam/serpentine";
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

function prepareCamCanvas(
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

function spotLineWidth(options: CamCanvasDrawOptions): number {
  const viewBoxWidth = options.viewBox[2];
  const spotBoardPx =
    viewBoxWidth > 0 ? (options.spotDiameterSource / viewBoxWidth) * options.boardWidthPx : 0;
  return Math.max(spotBoardPx * options.totalScale, MIN_STROKE_PX);
}

function strokeSegment(
  ctx: CanvasRenderingContext2D,
  from: [number, number],
  to: [number, number],
  options: CamCanvasDrawOptions,
  lineCap: CanvasLineCap,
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
  ctx.stroke();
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
  const lineCap = closed ? "butt" : "round";

  for (let i = 1; i < count; i += 1) {
    strokeSegment(ctx, points[i - 1], points[i], options, lineCap);
  }

  if (closed) {
    strokeSegment(ctx, points[count - 1], points[0], options, lineCap);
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

  const ctx = prepareCamCanvas(canvas, cssWidth, cssHeight);
  if (!ctx) {
    return;
  }

  ctx.strokeStyle = CAM_BURN_RGBA;
  ctx.lineWidth = spotLineWidth(options);

  for (const chain of options.chains) {
    strokeChain(ctx, chain, options);
  }
}

/** Partial toolpath for G-code execution preview (progress in source units). */
export function drawCamOverlayPartial(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  options: CamCanvasDrawOptions,
  traveledSource: number,
  showLaserHead: boolean,
): [number, number] | null {
  if (options.chains.length === 0) {
    return null;
  }

  const ctx = prepareCamCanvas(canvas, cssWidth, cssHeight);
  if (!ctx) {
    return null;
  }

  const lineWidth = spotLineWidth(options);
  ctx.strokeStyle = CAM_BURN_RGBA;
  ctx.lineWidth = lineWidth;

  let remaining = Math.max(0, traveledSource);
  let head: [number, number] | null = null;

  for (const chain of options.chains) {
    if (remaining <= 0) {
      break;
    }

    const { points } = chain;
    if (points.length < 2) {
      continue;
    }

    const closed = isClosedRing(points);
    const count = closed ? points.length - 1 : points.length;
    const lineCap = closed ? "butt" : "round";

    for (let i = 1; i < count; i += 1) {
      const from = points[i - 1];
      const to = points[i];
      const segLen = Math.hypot(to[0] - from[0], to[1] - from[1]);
      if (segLen < 1e-12) {
        continue;
      }

      if (remaining >= segLen) {
        strokeSegment(ctx, from, to, options, lineCap);
        remaining -= segLen;
        head = to;
        continue;
      }

      const t = remaining / segLen;
      const partial: [number, number] = [
        from[0] + (to[0] - from[0]) * t,
        from[1] + (to[1] - from[1]) * t,
      ];
      strokeSegment(ctx, from, partial, options, lineCap);
      head = partial;
      remaining = 0;
      break;
    }

    if (remaining > 0 && closed) {
      const from = points[count - 1];
      const to = points[0];
      const segLen = Math.hypot(to[0] - from[0], to[1] - from[1]);
      if (segLen >= 1e-12) {
        if (remaining >= segLen) {
          strokeSegment(ctx, from, to, options, lineCap);
          remaining -= segLen;
          head = to;
        } else {
          const t = remaining / segLen;
          const partial: [number, number] = [
            from[0] + (to[0] - from[0]) * t,
            from[1] + (to[1] - from[1]) * t,
          ];
          strokeSegment(ctx, from, partial, options, lineCap);
          head = partial;
          remaining = 0;
        }
      }
    }
  }

  if (showLaserHead && head) {
    drawLaserHead(ctx, head, options, lineWidth);
  }

  return head;
}

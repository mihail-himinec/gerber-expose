import { PX_PER_MM } from "./displayScale";

const MIN_LINE_SPACING_PX = 3;

export function drawViewerGrid(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  pan: { x: number; y: number },
  totalScale: number,
  viewBoxMm: [number, number, number, number],
  stepMm: number,
  flipHorizontal: boolean,
  boardWidthPx: number,
): void {
  if (cssWidth <= 0 || cssHeight <= 0) {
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

  const [minX, minY] = viewBoxMm;
  const stepPx = Math.max(stepMm * PX_PER_MM * totalScale, 1);
  const majorStepMm = stepMm * 5;
  const majorStepPx = stepPx * 5;

  const offsetMmY = mod(-minY, stepMm);
  const originY = pan.y + offsetMmY * PX_PER_MM * totalScale;

  if (stepPx >= MIN_LINE_SPACING_PX) {
    strokeVerticalLines(
      ctx,
      cssWidth,
      cssHeight,
      minX,
      stepMm,
      pan,
      totalScale,
      flipHorizontal,
      boardWidthPx,
      "rgba(255, 255, 255, 0.07)",
    );
    strokeLines(ctx, cssWidth, cssHeight, mod(originY, stepPx), stepPx, "rgba(255, 255, 255, 0.07)", false);
  }

  strokeVerticalLines(
    ctx,
    cssWidth,
    cssHeight,
    minX,
    majorStepMm,
    pan,
    totalScale,
    flipHorizontal,
    boardWidthPx,
    "rgba(255, 255, 255, 0.16)",
  );
  strokeLines(
    ctx,
    cssWidth,
    cssHeight,
    mod(originY, majorStepPx),
    majorStepPx,
    "rgba(255, 255, 255, 0.16)",
    false,
  );
}

function strokeVerticalLines(
  ctx: CanvasRenderingContext2D,
  cssWidth: number,
  cssHeight: number,
  minXMm: number,
  stepMm: number,
  pan: { x: number; y: number },
  totalScale: number,
  flipHorizontal: boolean,
  boardWidthPx: number,
  color: string,
): void {
  const stepPxScreen = stepMm * PX_PER_MM * totalScale;
  if (stepPxScreen < MIN_LINE_SPACING_PX) {
    return;
  }

  const boardPxAtScreen = (screenX: number) =>
    flipHorizontal
      ? boardWidthPx - (screenX - pan.x) / totalScale
      : (screenX - pan.x) / totalScale;

  const minBoardPx = Math.min(boardPxAtScreen(0), boardPxAtScreen(cssWidth));
  const maxBoardPx = Math.max(boardPxAtScreen(0), boardPxAtScreen(cssWidth));
  const minMmX = minXMm + minBoardPx / PX_PER_MM;
  const maxMmX = minXMm + maxBoardPx / PX_PER_MM;

  const startMmX = alignDown(minMmX, stepMm);
  const endMmX = maxMmX + stepMm;

  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();

  for (let mmX = startMmX; mmX <= endMmX; mmX += stepMm) {
    const boardPx = (mmX - minXMm) * PX_PER_MM;
    const screenX =
      pan.x + totalScale * (flipHorizontal ? boardWidthPx - boardPx : boardPx);

    if (screenX < -1 || screenX > cssWidth + 1) {
      continue;
    }

    const aligned = Math.round(screenX) + 0.5;
    ctx.moveTo(aligned, 0);
    ctx.lineTo(aligned, cssHeight);
  }

  ctx.stroke();
}

function alignDown(value: number, step: number): number {
  return Math.floor(value / step) * step;
}

function strokeLines(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  phase: number,
  step: number,
  color: string,
  vertical: boolean,
): void {
  if (step < MIN_LINE_SPACING_PX) {
    return;
  }

  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();

  const span = vertical ? width : height;
  const cross = vertical ? height : width;
  const start = phase - step;

  for (let pos = start; pos < span + step; pos += step) {
    if (pos < 0) {
      continue;
    }

    const aligned = Math.round(pos) + 0.5;
    if (vertical) {
      ctx.moveTo(aligned, 0);
      ctx.lineTo(aligned, cross);
    } else {
      ctx.moveTo(0, aligned);
      ctx.lineTo(cross, aligned);
    }
  }

  ctx.stroke();
}

function mod(value: number, step: number): number {
  return ((value % step) + step) % step;
}

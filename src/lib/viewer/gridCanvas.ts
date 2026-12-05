import { PX_PER_MM } from "./displayScale";
import type { GridStyle } from "./gridStyle";

const MIN_LINE_SPACING_PX = 3;
const MIN_PLUS_SPACING_PX = 8;
const PLUS_ARM_PX = 4;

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
  _boardHeightPx: number,
  style: GridStyle = "lines",
): void {
  if (cssWidth <= 0 || cssHeight <= 0) {
    return;
  }

  // Grid is stage-sized (usually fine); still avoid DPR>2.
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

  if (style === "plus") {
    drawPlusGrid(
      ctx,
      cssWidth,
      cssHeight,
      pan,
      totalScale,
      viewBoxMm,
      stepMm,
      flipHorizontal,
      boardWidthPx,
    );
    return;
  }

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

function mmToScreenX(
  mmX: number,
  minXMm: number,
  pan: { x: number; y: number },
  totalScale: number,
  flipHorizontal: boolean,
  boardWidthPx: number,
): number {
  const boardPx = (mmX - minXMm) * PX_PER_MM;
  return pan.x + totalScale * (flipHorizontal ? boardWidthPx - boardPx : boardPx);
}

function mmToScreenY(
  mmY: number,
  minYMm: number,
  pan: { x: number; y: number },
  totalScale: number,
): number {
  const boardPy = (mmY - minYMm) * PX_PER_MM;
  return pan.y + totalScale * boardPy;
}

function visibleMmRangeX(
  cssWidth: number,
  minXMm: number,
  pan: { x: number; y: number },
  totalScale: number,
  flipHorizontal: boolean,
  boardWidthPx: number,
): [number, number] {
  const boardPxAtScreen = (screenX: number) =>
    flipHorizontal
      ? boardWidthPx - (screenX - pan.x) / totalScale
      : (screenX - pan.x) / totalScale;

  const minBoardPx = Math.min(boardPxAtScreen(0), boardPxAtScreen(cssWidth));
  const maxBoardPx = Math.max(boardPxAtScreen(0), boardPxAtScreen(cssWidth));
  return [minXMm + minBoardPx / PX_PER_MM, minXMm + maxBoardPx / PX_PER_MM];
}

function visibleMmRangeY(
  cssHeight: number,
  minYMm: number,
  pan: { x: number; y: number },
  totalScale: number,
): [number, number] {
  const minBoardPy = -pan.y / totalScale;
  const maxBoardPy = (cssHeight - pan.y) / totalScale;
  return [minYMm + minBoardPy / PX_PER_MM, minYMm + maxBoardPy / PX_PER_MM];
}

function drawPlusAt(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  armPx: number,
  color: string,
): void {
  const half = armPx / 2;
  const sx = Math.round(x) + 0.5;
  const sy = Math.round(y) + 0.5;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(sx - half, sy);
  ctx.lineTo(sx + half, sy);
  ctx.moveTo(sx, sy - half);
  ctx.lineTo(sx, sy + half);
  ctx.stroke();
}

function isOnGrid(value: number, origin: number, step: number): boolean {
  const n = Math.round((value - origin) / step);
  return Math.abs(value - origin - n * step) < step * 1e-4;
}

function drawPlusGrid(
  ctx: CanvasRenderingContext2D,
  cssWidth: number,
  cssHeight: number,
  pan: { x: number; y: number },
  totalScale: number,
  viewBoxMm: [number, number, number, number],
  stepMm: number,
  flipHorizontal: boolean,
  boardWidthPx: number,
): void {
  const [minXMm, minYMm] = viewBoxMm;
  const stepPx = Math.max(stepMm * PX_PER_MM * totalScale, 1);
  const majorStepMm = stepMm * 5;
  const majorStepPx = stepPx * 5;

  const [minVisibleX, maxVisibleX] = visibleMmRangeX(
    cssWidth,
    minXMm,
    pan,
    totalScale,
    flipHorizontal,
    boardWidthPx,
  );
  const [minVisibleY, maxVisibleY] = visibleMmRangeY(cssHeight, minYMm, pan, totalScale);

  const armMinor = Math.min(PLUS_ARM_PX, Math.max(2, stepPx * 0.28));
  const armMajor = Math.min(PLUS_ARM_PX + 2, Math.max(3, majorStepPx * 0.22));

  if (stepPx >= MIN_PLUS_SPACING_PX) {
    const startX = alignDown(minVisibleX, stepMm);
    const endX = maxVisibleX + stepMm;
    const startY = alignDown(minVisibleY, stepMm);
    const endY = maxVisibleY + stepMm;

    for (let mmY = startY; mmY <= endY; mmY += stepMm) {
      const sy = mmToScreenY(mmY, minYMm, pan, totalScale);
      if (sy < -armMinor || sy > cssHeight + armMinor) {
        continue;
      }
      for (let mmX = startX; mmX <= endX; mmX += stepMm) {
        const sx = mmToScreenX(mmX, minXMm, pan, totalScale, flipHorizontal, boardWidthPx);
        if (sx < -armMinor || sx > cssWidth + armMinor) {
          continue;
        }
        const onMajor = isOnGrid(mmX, minXMm, majorStepMm) && isOnGrid(mmY, minYMm, majorStepMm);
        if (onMajor) {
          continue;
        }
        drawPlusAt(ctx, sx, sy, armMinor, "rgba(255, 255, 255, 0.14)");
      }
    }
  }

  if (majorStepPx >= MIN_PLUS_SPACING_PX) {
    const startX = alignDown(minVisibleX, majorStepMm);
    const endX = maxVisibleX + majorStepMm;
    const startY = alignDown(minVisibleY, majorStepMm);
    const endY = maxVisibleY + majorStepMm;

    for (let mmY = startY; mmY <= endY; mmY += majorStepMm) {
      const sy = mmToScreenY(mmY, minYMm, pan, totalScale);
      if (sy < -armMajor || sy > cssHeight + armMajor) {
        continue;
      }
      for (let mmX = startX; mmX <= endX; mmX += majorStepMm) {
        const sx = mmToScreenX(mmX, minXMm, pan, totalScale, flipHorizontal, boardWidthPx);
        if (sx < -armMajor || sx > cssWidth + armMajor) {
          continue;
        }
        drawPlusAt(ctx, sx, sy, armMajor, "rgba(255, 255, 255, 0.28)");
      }
    }
  }
}

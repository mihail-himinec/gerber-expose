import { stringifySvg } from "@tracespace/core";
import type { Element } from "hast";

import type { RasterGridParams } from "./exposurePitch";
import type { HatchSegment } from "./hatch";

export interface BitmapMask {
  grid: Uint8Array;
  width: number;
  height: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  pixelsPerUnit: number;
  filledPixels: number;
}

const MAX_CANVAS_EDGE = 8192;
const MAX_CANVAS_PIXELS = 20_000_000;

function layerMarkup(render: Element): string {
  const children = (render.children ?? []).filter(
    (child): child is Element => typeof child !== "string" && child.type === "element",
  );

  if (children.length > 0) {
    return children.map((child) => stringifySvg(child)).join("\n");
  }

  return stringifySvg(render);
}

function resolveCanvasSize(
  vbW: number,
  vbH: number,
  pixelsPerUnit: number,
): { width: number; height: number; effectivePixelsPerUnit: number } {
  let width = Math.max(1, Math.ceil(vbW * pixelsPerUnit));
  let height = Math.max(1, Math.ceil(vbH * pixelsPerUnit));

  const scaleLimits = [
    MAX_CANVAS_EDGE / width,
    MAX_CANVAS_EDGE / height,
    Math.sqrt(MAX_CANVAS_PIXELS / (width * height)),
  ].filter((limit) => Number.isFinite(limit) && limit > 0 && limit < 1);

  if (scaleLimits.length > 0) {
    const scale = Math.min(...scaleLimits);
    width = Math.max(1, Math.floor(width * scale));
    height = Math.max(1, Math.floor(height * scale));
  }

  return {
    width,
    height,
    effectivePixelsPerUnit: width / Math.max(vbW, 1e-9),
  };
}

/** Render tracespace layer SVG to binary mask — WYSIWYG with board preview. */
export async function rasterizeLayerToMask(
  render: Element,
  viewBox: [number, number, number, number],
  pixelsPerUnit: number,
): Promise<BitmapMask> {
  const [minX, minY, vbW, vbH] = viewBox;
  const maxX = minX + vbW;
  const maxY = minY + vbH;

  const { width, height, effectivePixelsPerUnit } = resolveCanvasSize(vbW, vbH, pixelsPerUnit);
  const inner = layerMarkup(render);
  // Parent stroke-width must be 0 — otherwise filled paths without stroke-width
  // inherit SVG default (1 user unit ≈ 1 inch) and blow up the exposure mask.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox.join(" ")}" width="${width}" height="${height}">
  <rect x="${minX}" y="${minY}" width="${vbW}" height="${vbH}" fill="#000"/>
  <g fill="#fff" stroke="#fff" stroke-width="0" color="#fff" fill-rule="evenodd">${inner}</g>
</svg>`;

  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  const image = await loadImage(url);
  await image.decode();

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    throw new Error("Canvas 2D недоступен");
  }

  ctx.drawImage(image, 0, 0, width, height);
  const data = ctx.getImageData(0, 0, width, height).data;
  const grid = new Uint8Array(width * height);
  let filledPixels = 0;

  for (let i = 0; i < width * height; i += 1) {
    if (data[i * 4] > 64) {
      grid[i] = 1;
      filledPixels += 1;
    }
  }

  if (filledPixels === 0) {
    throw new Error(
      "Слой не удалось rasterize — пустая маска. Проверьте, что слой виден на плате.",
    );
  }

  return {
    grid,
    width,
    height,
    minX,
    minY,
    maxX,
    maxY,
    pixelsPerUnit: effectivePixelsPerUnit,
    filledPixels,
  };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Не удалось загрузить SVG в canvas"));
    image.src = url;
  });
}

export function dilateMask(
  mask: BitmapMask,
  radiusX: number,
  radiusY: number,
): Uint8Array {
  const { grid, width, height } = mask;
  const out = new Uint8Array(width * height);

  for (let py = 0; py < height; py += 1) {
    for (let px = 0; px < width; px += 1) {
      if (!grid[py * width + px]) {
        continue;
      }

      for (let dy = -radiusY; dy <= radiusY; dy += 1) {
        const ny = py + dy;
        if (ny < 0 || ny >= height) {
          continue;
        }
        for (let dx = -radiusX; dx <= radiusX; dx += 1) {
          const nx = px + dx;
          if (nx >= 0 && nx < width) {
            out[ny * width + nx] = 1;
          }
        }
      }
    }
  }

  return out;
}

export interface MaskScanBounds {
  minPx: number;
  minPy: number;
  maxPx: number;
  maxPy: number;
}

export interface MaskScanOptions {
  bounds?: MaskScanBounds;
  /** Extra Y offsets as fractions of rowStep — fills pinholes at 45° corners. */
  bandFractions?: number[];
}

/** Morphological dilation for corner/pinhole coverage before scanline fill. */
export function dilateBinaryGrid(
  grid: Uint8Array,
  width: number,
  height: number,
  radiusX: number,
  radiusY: number,
): Uint8Array {
  const out = new Uint8Array(width * height);
  const rx = Math.max(0, radiusX);
  const ry = Math.max(0, radiusY);

  for (let py = 0; py < height; py += 1) {
    for (let px = 0; px < width; px += 1) {
      if (!grid[py * width + px]) {
        continue;
      }

      for (let dy = -ry; dy <= ry; dy += 1) {
        const ny = py + dy;
        if (ny < 0 || ny >= height) {
          continue;
        }
        for (let dx = -rx; dx <= rx; dx += 1) {
          const nx = px + dx;
          if (nx >= 0 && nx < width) {
            out[ny * width + nx] = 1;
          }
        }
      }
    }
  }

  return out;
}

function scanRowAtY(
  mask: BitmapMask,
  grid: Uint8Array,
  y: number,
  reverse: boolean,
  params: Pick<RasterGridParams, "rowStep" | "bridgeGap" | "endpointBleed">,
  ppu: number,
): HatchSegment[] {
  const { rowStep, bridgeGap, endpointBleed } = params;
  const { minX, minY, maxX, width, height } = mask;
  const py = Math.min(height - 1, Math.max(0, Math.round((y - minY) * ppu - 0.5)));
  const rowOffset = py * width;
  const runs: [number, number][] = [];
  let runStart = -1;

  for (let px = 0; px < width; px += 1) {
    if (grid[rowOffset + px]) {
      if (runStart < 0) {
        runStart = px;
      }
    } else if (runStart >= 0) {
      runs.push([runStart, px - 1]);
      runStart = -1;
    }
  }

  if (runStart >= 0) {
    runs.push([runStart, width - 1]);
  }

  const bridged = bridgeRuns(runs, Math.max(1, Math.ceil(bridgeGap * ppu)));
  const ordered = reverse ? [...bridged].reverse() : bridged;
  const segments: HatchSegment[] = [];

  for (const [px1, px2] of ordered) {
    let xStart = minX + px1 / ppu - endpointBleed;
    let xEnd = minX + (px2 + 1) / ppu + endpointBleed;
    xStart = Math.max(minX, xStart);
    xEnd = Math.min(maxX, xEnd);

    if (xEnd - xStart < rowStep * 0.05) {
      continue;
    }

    if (reverse) {
      segments.push({ x1: xEnd, y1: y, x2: xStart, y2: y });
    } else {
      segments.push({ x1: xStart, y1: y, x2: xEnd, y2: y });
    }
  }

  return segments;
}

function scanColumnAtX(
  mask: BitmapMask,
  grid: Uint8Array,
  x: number,
  reverse: boolean,
  params: Pick<RasterGridParams, "rowStep" | "bridgeGap" | "endpointBleed">,
  ppu: number,
): HatchSegment[] {
  const { rowStep, bridgeGap, endpointBleed } = params;
  const { minX, minY, maxY, width, height } = mask;
  const px = Math.min(width - 1, Math.max(0, Math.round((x - minX) * ppu - 0.5)));
  const runs: [number, number][] = [];
  let runStart = -1;

  for (let py = 0; py < height; py += 1) {
    if (grid[py * width + px]) {
      if (runStart < 0) {
        runStart = py;
      }
    } else if (runStart >= 0) {
      runs.push([runStart, py - 1]);
      runStart = -1;
    }
  }

  if (runStart >= 0) {
    runs.push([runStart, height - 1]);
  }

  const bridged = bridgeRuns(runs, Math.max(1, Math.ceil(bridgeGap * ppu)));
  const ordered = reverse ? [...bridged].reverse() : bridged;
  const segments: HatchSegment[] = [];

  for (const [py1, py2] of ordered) {
    let yStart = minY + py1 / ppu - endpointBleed;
    let yEnd = minY + (py2 + 1) / ppu + endpointBleed;
    yStart = Math.max(minY, yStart);
    yEnd = Math.min(maxY, yEnd);

    if (yEnd - yStart < rowStep * 0.05) {
      continue;
    }

    if (reverse) {
      segments.push({ x1: x, y1: yEnd, x2: x, y2: yStart });
    } else {
      segments.push({ x1: x, y1: yStart, x2: x, y2: yEnd });
    }
  }

  return segments;
}

/** Scan binary mask → horizontal engrave segments in SVG/viewBox coordinates. */
export function toolpathSegmentsFromMask(
  mask: BitmapMask,
  grid: Uint8Array,
  params: RasterGridParams,
  options: MaskScanBounds | MaskScanOptions = {},
): HatchSegment[] {
  const scanOptions: MaskScanOptions =
    "minPx" in options ? { bounds: options } : options;
  const { rowStep, pixelsPerUnit } = params;
  const { minY, maxY } = mask;
  const ppu = mask.pixelsPerUnit || pixelsPerUnit;
  const bounds = scanOptions.bounds;

  let scanMinY = minY;
  let scanMaxY = maxY;
  if (bounds) {
    scanMinY = Math.max(minY, minY + bounds.minPy / ppu);
    scanMaxY = Math.min(maxY, minY + (bounds.maxPy + 1) / ppu);
  }

  const bandFractions = scanOptions.bandFractions ?? [0];
  const rowCount = Math.max(1, Math.ceil((scanMaxY - scanMinY) / rowStep) + 1);
  const segments: HatchSegment[] = [];

  for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
    const reverse = rowIndex % 2 === 1;
    for (const band of bandFractions) {
      const y = scanMinY + (rowIndex + 0.5 + band) * rowStep;
      if (y < scanMinY - rowStep * 0.5 || y > scanMaxY + rowStep * 0.5) {
        continue;
      }
      segments.push(...scanRowAtY(mask, grid, y, reverse, params, ppu));
    }
  }

  return segments;
}

/** Vertical scan (90° cross-hatch) — fills gaps at diagonal trace bends. */
export function toolpathSegmentsFromMaskVertical(
  mask: BitmapMask,
  grid: Uint8Array,
  params: RasterGridParams,
  options: MaskScanBounds | MaskScanOptions = {},
): HatchSegment[] {
  const scanOptions: MaskScanOptions =
    "minPx" in options ? { bounds: options } : options;
  const { rowStep, pixelsPerUnit } = params;
  const { minX, maxX } = mask;
  const ppu = mask.pixelsPerUnit || pixelsPerUnit;
  const bounds = scanOptions.bounds;

  let scanMinX = minX;
  let scanMaxX = maxX;
  if (bounds) {
    scanMinX = Math.max(minX, minX + bounds.minPx / ppu);
    scanMaxX = Math.min(maxX, minX + (bounds.maxPx + 1) / ppu);
  }

  const bandFractions = scanOptions.bandFractions ?? [0];
  const colCount = Math.max(1, Math.ceil((scanMaxX - scanMinX) / rowStep) + 1);
  const segments: HatchSegment[] = [];

  for (let colIndex = 0; colIndex < colCount; colIndex += 1) {
    const reverse = colIndex % 2 === 1;
    for (const band of bandFractions) {
      const x = scanMinX + (colIndex + 0.5 + band) * rowStep;
      if (x < scanMinX - rowStep * 0.5 || x > scanMaxX + rowStep * 0.5) {
        continue;
      }
      segments.push(...scanColumnAtX(mask, grid, x, reverse, params, ppu));
    }
  }

  return segments;
}

function bridgeRuns(runs: [number, number][], maxGapPx: number): [number, number][] {
  if (runs.length <= 1) {
    return runs;
  }

  const sorted = [...runs].sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [sorted[0]];

  for (let i = 1; i < sorted.length; i += 1) {
    const prev = merged[merged.length - 1];
    const next = sorted[i];
    if (next[0] - prev[1] - 1 <= maxGapPx) {
      prev[1] = Math.max(prev[1], next[1]);
    } else {
      merged.push(next);
    }
  }

  return merged;
}

export function buildBitmapToolpath(
  mask: BitmapMask,
  params: RasterGridParams,
): HatchSegment[] {
  // WYSIWYG: SVG render already includes trace/aperture width — no extra dilation.
  return toolpathSegmentsFromMask(mask, mask.grid, params);
}

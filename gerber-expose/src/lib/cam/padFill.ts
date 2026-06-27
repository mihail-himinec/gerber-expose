import type { ExposureCamParams } from "./exposurePitch";
import type { EngraveChain } from "./serpentine";

function circleSteps(radius: number, pitch: number): number {
  return Math.max(24, Math.min(128, Math.ceil((radius * Math.PI * 2) / Math.max(pitch * 0.75, 1e-6))));
}

function circleRing(cx: number, cy: number, radius: number, pitch: number): EngraveChain {
  const steps = circleSteps(radius, pitch);
  const points: [number, number][] = [];

  for (let i = 0; i <= steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2;
    points.push([cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]);
  }

  return { points };
}

/**
 * Concentric rings from Gerber circle flash — cx, cy, r from plot-tree (no polygon tessellation).
 */
export function generateCircleConcentricFill(
  cx: number,
  cy: number,
  radius: number,
  params: ExposureCamParams,
  margin = 0,
): { chains: EngraveChain[]; ringCount: number } {
  if (radius <= 0) {
    return { chains: [], ringCount: 0 };
  }

  const pitch = Math.max(params.rowStep, 1e-6);
  const spotRadius = Math.max(params.spotRadius, pitch * 0.25);
  const stopRadius = Math.max(spotRadius * 1.5, pitch * 0.22);
  const usable = Math.max(0, radius - margin - spotRadius);
  const chains: EngraveChain[] = [];
  let ringCount = 0;

  if (usable * 2 <= spotRadius * 1.8) {
    chains.push(circleRing(cx, cy, Math.max(spotRadius, usable), pitch));
    return { chains, ringCount: 1 };
  }

  let currentR = radius - margin;
  if (radius >= spotRadius * 2.5) {
    currentR -= spotRadius;
  }

  for (let ring = 0; ring < 5000; ring += 1) {
    if (currentR < stopRadius) {
      break;
    }
    chains.push(circleRing(cx, cy, currentR, pitch));
    ringCount += 1;
    currentR -= pitch;
  }

  if (chains.length === 0) {
    chains.push(circleRing(cx, cy, Math.max(radius - spotRadius, stopRadius), pitch));
    ringCount = 1;
  }

  return { chains, ringCount };
}

function rectRing(x: number, y: number, width: number, height: number): EngraveChain {
  const x2 = x + width;
  const y2 = y + height;
  return {
    points: [
      [x, y],
      [x2, y],
      [x2, y2],
      [x, y2],
      [x, y],
    ],
  };
}

/**
 * Axis-aligned concentric rectangles — exact geometry for square/rect Gerber flashes.
 */
export function generateRectConcentricFill(
  x: number,
  y: number,
  xSize: number,
  ySize: number,
  params: ExposureCamParams,
  margin = 0,
): { chains: EngraveChain[]; ringCount: number } {
  if (xSize <= 0 || ySize <= 0) {
    return { chains: [], ringCount: 0 };
  }

  const pitch = Math.max(params.rowStep, 1e-6);
  const spotRadius = Math.max(params.spotRadius, pitch * 0.25);
  const stopSize = Math.max(spotRadius * 1.5, pitch * 0.22) * 2;
  const minDim = Math.min(xSize, ySize);
  const chains: EngraveChain[] = [];
  let ringCount = 0;

  let left = x + margin;
  let top = y + margin;
  let right = x + xSize - margin;
  let bottom = y + ySize - margin;
  let width = right - left;
  let height = bottom - top;

  if (width <= 0 || height <= 0) {
    return { chains: [], ringCount: 0 };
  }

  if (minDim * 2 <= spotRadius * 1.8) {
    chains.push(rectRing(left, top, width, height));
    return { chains, ringCount: 1 };
  }

  if (minDim >= spotRadius * 2.5) {
    left += spotRadius;
    top += spotRadius;
    right -= spotRadius;
    bottom -= spotRadius;
    width = right - left;
    height = bottom - top;
  }

  for (let ring = 0; ring < 5000; ring += 1) {
    if (width < stopSize || height < stopSize) {
      break;
    }
    chains.push(rectRing(left, top, width, height));
    ringCount += 1;
    left += pitch;
    top += pitch;
    right -= pitch;
    bottom -= pitch;
    width = right - left;
    height = bottom - top;
  }

  if (chains.length === 0) {
    const fallbackW = Math.max(width, stopSize * 0.5);
    const fallbackH = Math.max(height, stopSize * 0.5);
    chains.push(rectRing(left, top, fallbackW, fallbackH));
    ringCount = 1;
  }

  return { chains, ringCount };
}

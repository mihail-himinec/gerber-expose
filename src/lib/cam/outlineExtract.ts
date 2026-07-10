import { IMAGE_PATH } from "@tracespace/plotter";
import type { PlotResult } from "@tracespace/core";

import { pathSubchainsFromSegments, type Point } from "./extractGeometry";

export interface OutlineLoop {
  centerline: Point[];
  strokeWidth: number;
  area: number;
}

interface OutlineStroke {
  chain: Point[];
  strokeWidth: number;
  used: boolean;
}

function signedArea(polygon: Point[]): number {
  let sum = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const [x1, y1] = polygon[i];
    const [x2, y2] = polygon[(i + 1) % polygon.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

function endpointsEqual(a: Point, b: Point, tol: number): boolean {
  return Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;
}

function isClosed(chain: Point[], tol: number): boolean {
  return chain.length >= 3 && endpointsEqual(chain[0], chain[chain.length - 1], tol);
}

/**
 * Gerber outlines are often drawn as separate pen-down strokes (edges + corner arcs),
 * sometimes across multiple IMAGE_PATH graphics. Stitch those open subchains into
 * closed perimeter loops before CAM offsetting — otherwise an L-shaped fragment
 * force-closed with a chord becomes a board diagonal.
 */
function stitchClosedLoops(strokes: OutlineStroke[], joinTol: number): OutlineLoop[] {
  const items = strokes.map((stroke) => ({ ...stroke, used: false }));
  const loops: OutlineLoop[] = [];

  for (let seed = 0; seed < items.length; seed += 1) {
    if (items[seed].used) {
      continue;
    }

    if (isClosed(items[seed].chain, joinTol)) {
      items[seed].used = true;
      const areaSigned = signedArea(items[seed].chain);
      const area = Math.abs(areaSigned);
      if (area >= 1e-9) {
        loops.push({
          centerline: areaSigned < 0 ? [...items[seed].chain].reverse() : items[seed].chain,
          strokeWidth: items[seed].strokeWidth,
          area,
        });
      }
      continue;
    }

    let loop = [...items[seed].chain];
    let strokeWidth = items[seed].strokeWidth;
    items[seed].used = true;
    let extended = true;

    while (extended) {
      extended = false;
      if (isClosed(loop, joinTol)) {
        break;
      }

      const head = loop[0];
      const tail = loop[loop.length - 1];

      for (const item of items) {
        if (item.used || item.chain.length < 2 || isClosed(item.chain, joinTol)) {
          continue;
        }

        const chain = item.chain;
        const start = chain[0];
        const end = chain[chain.length - 1];

        if (endpointsEqual(tail, start, joinTol)) {
          loop.push(...chain.slice(1));
          item.used = true;
          strokeWidth = Math.max(strokeWidth, item.strokeWidth);
          extended = true;
          break;
        }
        if (endpointsEqual(tail, end, joinTol)) {
          for (let i = chain.length - 2; i >= 0; i -= 1) {
            loop.push(chain[i]);
          }
          item.used = true;
          strokeWidth = Math.max(strokeWidth, item.strokeWidth);
          extended = true;
          break;
        }
        if (endpointsEqual(head, end, joinTol)) {
          loop = [...chain.slice(0, -1), ...loop];
          item.used = true;
          strokeWidth = Math.max(strokeWidth, item.strokeWidth);
          extended = true;
          break;
        }
        if (endpointsEqual(head, start, joinTol)) {
          loop = [...chain.slice(1).reverse(), ...loop];
          item.used = true;
          strokeWidth = Math.max(strokeWidth, item.strokeWidth);
          extended = true;
          break;
        }
      }
    }

    if (!isClosed(loop, joinTol) || loop.length < 3) {
      continue;
    }

    const areaSigned = signedArea(loop);
    const area = Math.abs(areaSigned);
    if (area < 1e-9) {
      continue;
    }
    loops.push({
      centerline: areaSigned < 0 ? [...loop].reverse() : loop,
      strokeWidth,
      area,
    });
  }

  return loops;
}

/** Closed board-outline loops (plot coords, CCW) from the outline layer. */
export function extractOutlineLoops(plotResult: PlotResult, layerId: string): OutlineLoop[] {
  const tree = plotResult.plotTreesById[layerId];
  if (!tree) {
    return [];
  }

  const strokes: OutlineStroke[] = [];
  let maxStroke = 0.01;

  for (const child of tree.children) {
    if (child.type !== IMAGE_PATH) {
      continue;
    }
    const strokeWidth = Math.max(child.width, 0.01);
    maxStroke = Math.max(maxStroke, strokeWidth);
    for (const chain of pathSubchainsFromSegments(child.segments)) {
      if (chain.length >= 2) {
        strokes.push({ chain, strokeWidth, used: false });
      }
    }
  }

  if (strokes.length === 0) {
    return [];
  }

  // Endpoint gaps in Gerber outlines are often larger than stroke*0.05 (esp. thin
  // silk-like outline apertures). Use a generous absolute join tolerance.
  const joinTol = Math.max(maxStroke * 0.75, 0.05);
  const candidates = stitchClosedLoops(strokes, joinTol);
  if (candidates.length === 0) {
    return [];
  }

  // Drop tiny loops (mounting-hole circles, fiducials) — keep real board outlines.
  const maxArea = candidates.reduce((max, item) => Math.max(max, item.area), 0);
  return candidates.filter((item) => item.area >= maxArea * 0.05);
}

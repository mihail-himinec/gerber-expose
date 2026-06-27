import type { BitmapMask } from "./bitmapFill";
import { labelConnectedComponents, type ComponentStats } from "./bitmapComponents";
import { intersectPolygons, offsetPolygons, polygonArea } from "./clipperGeom";
import { boundingBox, type Point } from "./extractGeometry";
import { polygonMinDimension } from "./extractGeometry";
import { scanLineIntervals } from "./hatch";
import {
  isComplexFillRegion,
  maxScanlineIntervalCount,
} from "./polygonTopology";

const MIN_PART_AREA_FACTOR = 6;

function splitDistances(polygon: Point[], pitch: number): number[] {
  const cappedWidth = Math.min(polygonMinDimension(polygon), pitch * 6);
  const fromWidth = [0.35, 0.45, 0.55].map((ratio) => cappedWidth * ratio);
  const fromPitch = [1, 1.5, 2.5, 4, 6, 8, 10, 12].map((factor) => pitch * factor);
  return [...new Set([...fromWidth, ...fromPitch])]
    .filter((distance) => distance > pitch * 0.4)
    .sort((a, b) => a - b);
}

function trySplitAt(polygon: Point[], splitDist: number, pitch: number): Point[][] {
  const minPartArea = pitch * pitch * MIN_PART_AREA_FACTOR;
  const shrunk = offsetPolygons([polygon], -splitDist);

  if (shrunk.length <= 1) {
    return [polygon];
  }

  const parts: Point[][] = [];

  for (const core of shrunk) {
    if (polygonArea(core) < minPartArea) {
      continue;
    }

    const expanded = offsetPolygons([core], splitDist);
    for (const blob of expanded) {
      const clipped = intersectPolygons([blob], [polygon]);
      for (const part of clipped) {
        if (polygonArea(part) >= minPartArea) {
          parts.push(part);
        }
      }
    }
  }

  return parts.length > 0 ? parts : [polygon];
}

/**
 * Split merged copper at narrow necks (Y-junctions, trace forks) so fill
 * does not bridge across concave voids. Recurses until each part is simply connected.
 */
export function decomposeRegionAtNecks(polygon: Point[], pitch: number): Point[][] {
  if (polygon.length < 3) {
    return [];
  }

  const simple =
    !isComplexFillRegion(polygon, pitch) && maxScanlineIntervalCount(polygon, pitch) <= 1;

  if (simple) {
    return [polygon];
  }

  for (const splitDist of splitDistances(polygon, pitch)) {
    const parts = trySplitAt(polygon, splitDist, pitch);
    if (parts.length > 1) {
      return parts.flatMap((part) => decomposeRegionAtNecks(part, pitch));
    }
  }

  if (maxScanlineIntervalCount(polygon, pitch) > 1) {
    const rasterParts = decomposeByRasterComponents(polygon, pitch);
    if (rasterParts.length > 1) {
      return rasterParts.flatMap((part) => decomposeRegionAtNecks(part, pitch));
    }
  }

  return [polygon];
}

function rasterizePolygonMask(polygon: Point[], pitch: number): BitmapMask {
  const pad = pitch * 2;
  const bb = boundingBox([polygon]);
  const minX = bb.minX - pad;
  const minY = bb.minY - pad;
  const maxX = bb.maxX + pad;
  const maxY = bb.maxY + pad;
  const pixelsPerUnit = Math.max(12 / pitch, 120);
  const width = Math.max(1, Math.ceil((maxX - minX) * pixelsPerUnit));
  const height = Math.max(1, Math.ceil((maxY - minY) * pixelsPerUnit));
  const grid = new Uint8Array(width * height);
  let filledPixels = 0;

  for (let py = 0; py < height; py += 1) {
    const y = minY + (py + 0.5) / pixelsPerUnit;
    const intervals = scanLineIntervals([polygon], y);
    const rowOffset = py * width;

    for (const [x1, x2] of intervals) {
      const px1 = Math.max(0, Math.floor((x1 - minX) * pixelsPerUnit));
      const px2 = Math.min(width, Math.ceil((x2 - minX) * pixelsPerUnit));
      for (let px = px1; px < px2; px += 1) {
        if (grid[rowOffset + px] === 0) {
          grid[rowOffset + px] = 1;
          filledPixels += 1;
        }
      }
    }
  }

  return { grid, width, height, minX, minY, maxX, maxY, pixelsPerUnit, filledPixels };
}

function componentClipRect(stats: ComponentStats, mask: BitmapMask, pitch: number): Point[] {
  const pad = pitch * 0.35;
  const x1 = mask.minX + stats.minPx / mask.pixelsPerUnit - pad;
  const y1 = mask.minY + stats.minPy / mask.pixelsPerUnit - pad;
  const x2 = mask.minX + (stats.maxPx + 1) / mask.pixelsPerUnit + pad;
  const y2 = mask.minY + (stats.maxPy + 1) / mask.pixelsPerUnit + pad;
  return [
    [x1, y1],
    [x2, y1],
    [x2, y2],
    [x1, y2],
  ];
}

/** Split multi-lobe merged polygons into separate simply-connected parts. */
function decomposeByRasterComponents(polygon: Point[], pitch: number): Point[][] {
  const mask = rasterizePolygonMask(polygon, pitch);
  const { components } = labelConnectedComponents(mask);
  const minPartArea = pitch * pitch * MIN_PART_AREA_FACTOR;

  if (components.length <= 1) {
    return [polygon];
  }

  const parts: Point[][] = [];

  for (const stats of components) {
    if (stats.pixelCount < 8) {
      continue;
    }

    const clipRect = componentClipRect(stats, mask, pitch);
    const clipped = intersectPolygons([polygon], [clipRect]);
    for (const part of clipped) {
      if (polygonArea(part) >= minPartArea) {
        parts.push(part);
      }
    }
  }

  return parts.length > 1 ? parts : [polygon];
}

export function decomposeAllRegions(polygons: Point[][], pitch: number): Point[][] {
  const result: Point[][] = [];

  for (const polygon of polygons) {
    result.push(...decomposeRegionAtNecks(polygon, pitch));
  }

  return result;
}

export function isSimplyConnectedRegion(polygon: Point[], pitch: number): boolean {
  return maxScanlineIntervalCount(polygon, pitch) <= 1;
}

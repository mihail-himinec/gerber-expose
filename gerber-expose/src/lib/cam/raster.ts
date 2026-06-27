import type { Point } from "./extractGeometry";
import { scanLineIntervals } from "./hatch";
import type { HatchSegment } from "./hatch";
import type { RasterGridParams } from "./exposurePitch";

type Bbox = { minX: number; minY: number; maxX: number; maxY: number };

/**
 * Bitmap raster with row pitch tied to spot overlap, band sampling, dilation,
 * and run bridging — avoids gaps and pinholes between scanlines.
 */
export function generateRasterHatch(
  polygons: Point[][],
  bbox: Bbox,
  params: RasterGridParams,
): HatchSegment[] {
  const { rowStep, spotRadius, bridgeGap, endpointBleed, pixelsPerUnit } = params;
  const minX = bbox.minX;
  const minY = bbox.minY;
  const maxX = bbox.maxX;
  const maxY = bbox.maxY;

  const width = Math.max(1, Math.ceil((maxX - minX) * pixelsPerUnit));
  const height = Math.max(1, Math.ceil((maxY - minY) * pixelsPerUnit));

  if (polygons.length === 0) {
    return [];
  }

  let grid = new Uint8Array(width * height);
  const bandOffsets = [-0.4, -0.15, 0, 0.15, 0.4];
  const rowCount = Math.max(1, Math.ceil((maxY - minY) / rowStep) + 1);

  for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
    const yCenter = minY + (rowIndex + 0.5) * rowStep;

    for (const offset of bandOffsets) {
      const y = yCenter + offset * rowStep;
      if (y < minY - rowStep || y > maxY + rowStep) {
        continue;
      }

      const intervals = scanLineIntervals(polygons, y);
      const py = Math.min(height - 1, Math.max(0, Math.floor((y - minY) * pixelsPerUnit)));
      const rowOffset = py * width;

      for (const [x1, x2] of intervals) {
        const px1 = Math.max(0, Math.floor((x1 - minX) * pixelsPerUnit));
        const px2 = Math.min(width - 1, Math.ceil((x2 - minX) * pixelsPerUnit));
        for (let px = px1; px < px2; px += 1) {
          grid[rowOffset + px] = 1;
        }
      }
    }
  }

  const dilateX = Math.max(1, Math.ceil(spotRadius * pixelsPerUnit * 0.55));
  const dilateY = Math.max(1, Math.ceil(rowStep * pixelsPerUnit * 0.45));
  grid = dilateGrid(grid, width, height, dilateX, dilateY);

  const rawSegments: HatchSegment[] = [];

  for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
    const y = minY + (rowIndex + 0.5) * rowStep;
    const reverse = rowIndex % 2 === 1;
    const py = Math.min(
      height - 1,
      Math.max(0, Math.round((y - minY) * pixelsPerUnit - 0.5)),
    );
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

    const bridged = bridgeRuns(runs, Math.max(1, Math.ceil(bridgeGap * pixelsPerUnit)));
    const ordered = reverse ? [...bridged].reverse() : bridged;

    for (const [px1, px2] of ordered) {
      let xStart = minX + px1 / pixelsPerUnit - endpointBleed;
      let xEnd = minX + (px2 + 1) / pixelsPerUnit + endpointBleed;
      xStart = Math.max(minX, xStart);
      xEnd = Math.min(maxX, xEnd);

      if (xEnd - xStart < rowStep * 0.05) {
        continue;
      }

      if (reverse) {
        rawSegments.push({ x1: xEnd, y1: y, x2: xStart, y2: y });
      } else {
        rawSegments.push({ x1: xStart, y1: y, x2: xEnd, y2: y });
      }
    }
  }

  return rawSegments;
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

function dilateGrid(
  grid: Uint8Array,
  width: number,
  height: number,
  radiusX: number,
  radiusY: number,
): Uint8Array {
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

/** Merge collinear segments on the same row when the gap is smaller than the laser spot. */
export function bridgeSegmentGaps(segments: HatchSegment[], bridgeGap: number): HatchSegment[] {
  if (segments.length <= 1 || bridgeGap <= 0) {
    return segments;
  }

  const yTol = Math.max(bridgeGap * 0.05, 1e-6);
  const byRow = new Map<number, HatchSegment[]>();

  for (const segment of segments) {
    const key = Math.round(segment.y1 / yTol);
    const row = byRow.get(key) ?? [];
    row.push(segment);
    byRow.set(key, row);
  }

  const merged: HatchSegment[] = [];

  for (const row of byRow.values()) {
    const normalized = row.map((segment) =>
      segment.x1 <= segment.x2
        ? segment
        : { x1: segment.x2, y1: segment.y1, x2: segment.x1, y2: segment.y2 },
    );
    normalized.sort((a, b) => a.x1 - b.x1);

    let current = normalized[0];
    for (let i = 1; i < normalized.length; i += 1) {
      const next = normalized[i];
      if (Math.abs(current.y1 - next.y1) <= yTol && next.x1 - current.x2 <= bridgeGap) {
        current = {
          x1: current.x1,
          y1: current.y1,
          x2: Math.max(current.x2, next.x2),
          y2: current.y1,
        };
      } else {
        merged.push(current);
        current = next;
      }
    }
    merged.push(current);
  }

  return merged;
}

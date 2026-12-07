import {
  IMAGE_PATH,
  IMAGE_REGION,
  IMAGE_SHAPE,
  type ImageTree,
} from "../gerber/own/plotTypes";

import { flattenBoardLayer, type LayerFlattenItem } from "../cam/boardPlan";
import {
  boundingBox,
  pathIsClosed,
  pathSubchainsFromSegments,
  polygonAspectRatio,
  regionContoursFromSegments,
  shapeToPolygon,
  type Point,
} from "../cam/extractGeometry";
import { isComplexFillRegion } from "../cam/polygonTopology";
import { polarityRegionGroups } from "./polarity";
import type { FlattenedIsland, FlattenedLayer, LayerModel } from "./types";

function classifyShapePolygon(polygon: Point[], pitch: number): "pour" | "pad" {
  if (isComplexFillRegion(polygon, pitch)) {
    return "pour";
  }
  if (polygonAspectRatio(polygon) > 3.5) {
    return "pour";
  }
  return "pad";
}

const SOURCE_BY_CODE = ["trace", "pour", "pad"] as const;

function shapeSource(polygon: Point[], pitch: number): 1 | 2 {
  return classifyShapePolygon(polygon, pitch) === "pour" ? 1 : 2;
}

function appendPlotItems(
  items: LayerFlattenItem[],
  plotTree: ImageTree,
  pitch: number,
  skipRegions: boolean,
): void {
  for (const child of plotTree.children) {
    if (skipRegions && child.type === IMAGE_REGION) {
      continue;
    }
    if (child.type === IMAGE_REGION) {
      const contours = regionContoursFromSegments(child.segments).filter(
        (contour) => contour.length >= 3,
      );
      if (contours.length === 0) {
        continue;
      }
      items.push({
        kind: 1,
        chains: contours,
        radius: 0,
        closed: [],
        evenOdd: contours.length > 1,
        source: 1,
      });
      continue;
    }
    if (child.type === IMAGE_PATH) {
      const width = Math.max(child.width, 0.01);
      const subchains = pathSubchainsFromSegments(child.segments).filter((chain) => chain.length >= 2);
      if (subchains.length === 0) {
        continue;
      }
      items.push({
        kind: 0,
        chains: subchains,
        radius: width / 2,
        closed: subchains.map((chain) => pathIsClosed(chain, width)),
        evenOdd: false,
        source: 0,
      });
      continue;
    }
    if (child.type === IMAGE_SHAPE) {
      const polygon = shapeToPolygon(child.shape);
      if (!polygon || polygon.length < 3) {
        continue;
      }
      items.push({
        kind: 1,
        chains: [polygon],
        radius: 0,
        closed: [],
        evenOdd: false,
        source: shapeSource(polygon, pitch),
      });
    }
  }
}

function islandsFromKernel(items: LayerFlattenItem[]): FlattenedIsland[] | null {
  const batched = flattenBoardLayer(items);
  if (!batched) {
    return null;
  }
  return batched.map((island) => ({
    contours: island.contours,
    evenOdd: island.evenOdd,
    source: SOURCE_BY_CODE[island.source],
  }));
}

/** Plot order. A clear-polarity pour is first; its regions are not repeated as fills. */
export function layerFlattenItems(model: LayerModel, pitch: number): LayerFlattenItem[] {
  const items: LayerFlattenItem[] = [];
  const { plotTree, polarity } = model;

  if (polarity.usesClear && polarity.composedPour && polarity.composedPour.length > 0) {
    const valid = polarity.composedPour.filter((contour) => contour.length >= 3);
    if (valid.length > 0) {
      items.push({
        kind: 1,
        chains: valid,
        radius: 0,
        closed: [],
        evenOdd: valid.length > 1,
        source: 1,
      });
    }
  } else if (polarity.usesClear) {
    const groups = polarityRegionGroups(model.parseTree, plotTree);
    if (groups) {
      items.push({
        kind: 2,
        chains: groups.dark,
        radius: 0,
        closed: [],
        evenOdd: false,
        source: 1,
      });
      if (groups.clear.length > 0) {
        items.push({
          kind: 3,
          chains: groups.clear,
          radius: 0,
          closed: [],
          evenOdd: false,
          source: 1,
        });
      }
    }
  }

  appendPlotItems(items, plotTree, pitch, polarity.usesClear);
  return items;
}

function layerFromIslands(islands: FlattenedIsland[]): FlattenedLayer {
  const allContours = islands.flatMap((island) => island.contours);
  const bounds =
    allContours.length > 0
      ? boundingBox(allContours)
      : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return { islands, bounds };
}

/** Board outline — centerline strokes, no buffered fill polygons. */
export function flattenOutlineLayer(plotTree: ImageTree): FlattenedLayer {
  const islands: FlattenedIsland[] = [];

  for (const child of plotTree.children) {
    if (child.type !== IMAGE_PATH) {
      continue;
    }

    const strokeWidth = Math.max(child.width, 0.01);
    const subchains = pathSubchainsFromSegments(child.segments);
    for (const chain of subchains) {
      if (chain.length < 2) {
        continue;
      }
      islands.push({
        contours: [chain],
        evenOdd: false,
        source: "trace",
        strokeWidth,
      });
    }
  }

  const allContours = islands.flatMap((island) => island.contours);
  const bounds =
    allContours.length > 0
      ? boundingBox(allContours)
      : { minX: 0, minY: 0, maxX: 0, maxY: 0 };

  return { islands, bounds, strokeOnly: true };
}

/**
 * LayerModel → filled islands through the board kernel only.
 * Returns an empty layer when wasm is not loaded (no JS buffer fallback).
 */
export function flattenLayerModel(model: LayerModel, pitch: number): FlattenedLayer {
  const kernelIslands = islandsFromKernel(layerFlattenItems(model, pitch));
  return layerFromIslands(kernelIslands ?? []);
}

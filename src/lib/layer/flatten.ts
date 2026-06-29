import type { GerberTree } from "@tracespace/parser";
import {
  IMAGE_PATH,
  IMAGE_REGION,
  IMAGE_SHAPE,
  type ImageGraphic,
  type ImagePath,
  type ImageTree,
} from "@tracespace/plotter";

import { bufferStrokePolyline } from "../cam/clipperGeom";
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
import type { LayerModel } from "./types";
import { flattenPolarityPour, parseTreeUsesClearPolarity } from "./polarity";
import type { FlattenedIsland, FlattenedLayer } from "./types";

function classifyShapePolygon(polygon: Point[], pitch: number): "pour" | "pad" {
  if (isComplexFillRegion(polygon, pitch)) {
    return "pour";
  }
  if (polygonAspectRatio(polygon) > 3.5) {
    return "pour";
  }
  return "pad";
}

function graphicToIslands(graphic: ImageGraphic, pitch: number): FlattenedIsland[] {
  switch (graphic.type) {
    case IMAGE_REGION: {
      const contours = regionContoursFromSegments(graphic.segments).filter(
        (contour) => contour.length >= 3,
      );
      if (contours.length === 0) {
        return [];
      }
      return [
        {
          contours,
          evenOdd: contours.length > 1,
          source: "pour",
        },
      ];
    }

    case IMAGE_PATH:
      return pathGraphicToIslands(graphic);

    case IMAGE_SHAPE: {
      const polygon = shapeToPolygon(graphic.shape);
      if (!polygon || polygon.length < 3) {
        return [];
      }
      const source = classifyShapePolygon(polygon, pitch);
      return [
        {
          contours: [polygon],
          evenOdd: false,
          source: source === "pour" ? "pour" : "pad",
        },
      ];
    }

    default:
      return [];
  }
}

/** One plot graphic → islands; closed stroke chains stay grouped for even-odd (O, e, 8). */
function pathGraphicToIslands(path: ImagePath): FlattenedIsland[] {
  const width = Math.max(path.width, 0.01);
  const half = width / 2;
  const subchains = pathSubchainsFromSegments(path.segments);
  const closedLoops: Point[][] = [];
  const islands: FlattenedIsland[] = [];

  for (const chain of subchains) {
    if (chain.length < 2) {
      continue;
    }

    const loops = bufferStrokePolyline(chain, half, false).filter(
      (loop) => loop.length >= 3,
    );
    if (loops.length === 0) {
      continue;
    }

    if (pathIsClosed(chain, width)) {
      closedLoops.push(...loops);
      continue;
    }

    // A single stroke whose buffer produced more than one contour has self-overlapped
    // into a ring (outer boundary + inner hole) — e.g. a silk circle or the bowl of an
    // open-drawn "e". Keep the contours grouped as one even-odd island so the interior
    // stays open in CAM hatching, matching the viewer's nonzero compositing.
    if (loops.length > 1) {
      islands.push({
        contours: loops,
        evenOdd: true,
        source: "trace",
      });
      continue;
    }

    islands.push({
      contours: loops,
      evenOdd: false,
      source: "trace",
    });
  }

  if (closedLoops.length > 0) {
    islands.unshift({
      contours: closedLoops,
      evenOdd: closedLoops.length > 1,
      source: "trace",
    });
  }

  return islands;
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
 * LayerModel → filled islands (strokes buffered, pour boolean applied).
 */
export function flattenLayerModel(model: LayerModel, pitch: number): FlattenedLayer {
  const islands: FlattenedIsland[] = [];
  const { plotTree, polarity } = model;

  if (polarity.usesClear && polarity.composedPour && polarity.composedPour.length > 0) {
    const valid = polarity.composedPour.filter((poly) => poly.length >= 3);
    if (valid.length > 0) {
      islands.push({
        contours: valid,
        evenOdd: valid.length > 1,
        source: "pour",
      });
    }
  }

  for (const child of plotTree.children) {
    if (polarity.usesClear && child.type === IMAGE_REGION) {
      continue;
    }
    islands.push(...graphicToIslands(child, pitch));
  }

  const allContours = islands.flatMap((island) => island.contours);
  const bounds =
    allContours.length > 0
      ? boundingBox(allContours)
      : { minX: 0, minY: 0, maxX: 0, maxY: 0 };

  return { islands, bounds };
}

/**
 * Gerber plot tree → filled islands (vector CAM source of truth).
 * Prefer flattenLayerModel when a LayerModel is already built.
 */
export function flattenLayer(
  plotTree: ImageTree,
  parseTree: GerberTree | undefined,
  pitch: number,
): FlattenedLayer {
  if (parseTree) {
    return flattenLayerModel(
      {
        layerId: "",
        parseTree,
        plotTree,
        elements: [],
        polarity: {
          usesClear: parseTreeUsesClearPolarity(parseTree),
          composedPour: parseTreeUsesClearPolarity(parseTree)
            ? flattenPolarityPour(parseTree, plotTree)
            : null,
        },
      },
      pitch,
    );
  }

  const islands: FlattenedIsland[] = [];
  for (const child of plotTree.children) {
    islands.push(...graphicToIslands(child, pitch));
  }

  const allContours = islands.flatMap((island) => island.contours);
  const bounds =
    allContours.length > 0
      ? boundingBox(allContours)
      : { minX: 0, minY: 0, maxX: 0, maxY: 0 };

  return { islands, bounds };
}

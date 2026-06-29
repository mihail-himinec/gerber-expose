import {
  IMAGE_PATH,
  IMAGE_REGION,
  IMAGE_SHAPE,
  CIRCLE,
  RECTANGLE,
  type ImageGraphic,
  type ImageTree,
} from "@tracespace/plotter";

import type { Point } from "./extractGeometry";
import { polygonArea } from "./clipperGeom";
import {
  pathIsClosed,
  pathSubchainsFromSegments,
  polygonAspectRatio,
  rectangleShapeToPolygon,
  regionContoursFromSegments,
  shapeToPolygon,
} from "./extractGeometry";
import { isComplexFillRegion } from "./polygonTopology";

export type ExposureElementKind = "trace" | "pad" | "pour";

/** Gerber stroke from plot-tree: centerline path + aperture width. */
export interface TraceElement {
  kind: "trace";
  centerline: Point[];
  width: number;
  closed: boolean;
}

/** Native pad geometry from Gerber flash — not tessellated SVG paths. */
export type PadShape =
  | { type: "circle"; cx: number; cy: number; r: number }
  | { type: "rect"; x: number; y: number; xSize: number; ySize: number; r?: number }
  | { type: "polygon"; points: Point[] };

export interface PadElement {
  kind: "pad";
  shape: PadShape;
}

export interface PourElement {
  kind: "pour";
  /** One closed contour per pen-up subchain; multiple contours → even-odd holes. */
  contours: Point[][];
}

export type ExposureElement = TraceElement | PadElement | PourElement;

function classifyShapePolygon(polygon: Point[], pitch: number): ExposureElementKind {
  if (isComplexFillRegion(polygon, pitch)) {
    return "pour";
  }
  if (polygonAspectRatio(polygon) > 3.5) {
    return "pour";
  }
  return "pad";
}

function collectExposureElement(
  graphic: ImageGraphic,
  pitch: number,
  elements: ExposureElement[],
): void {
  switch (graphic.type) {
    case IMAGE_PATH: {
      const width = Math.max(graphic.width, 0.01);
      const subchains = pathSubchainsFromSegments(graphic.segments);
      for (const centerline of subchains) {
        if (centerline.length < 2) {
          continue;
        }
        const closed = pathIsClosed(centerline, width);
        elements.push({
          kind: "trace",
          centerline: closed ? centerline.slice(0, -1) : centerline,
          width,
          closed,
        });
      }
      break;
    }
    case IMAGE_REGION: {
      const contours = regionContoursFromSegments(graphic.segments);
      if (contours.length > 0) {
        elements.push({ kind: "pour", contours });
      }
      break;
    }
    case IMAGE_SHAPE: {
      const shape = graphic.shape;
      if (shape.type === CIRCLE) {
        elements.push({
          kind: "pad",
          shape: { type: "circle", cx: shape.cx, cy: shape.cy, r: shape.r },
        });
        return;
      }
      if (shape.type === RECTANGLE) {
        elements.push({
          kind: "pad",
          shape: {
            type: "rect",
            x: shape.x,
            y: shape.y,
            xSize: shape.xSize,
            ySize: shape.ySize,
            r: shape.r,
          },
        });
        return;
      }
      const polygon = shapeToPolygon(shape);
      if (!polygon || polygon.length < 3) {
        return;
      }
      const kind = classifyShapePolygon(polygon, pitch);
      if (kind === "pour") {
        elements.push({ kind: "pour", contours: [polygon] });
      } else {
        elements.push({ kind: "pad", shape: { type: "polygon", points: polygon } });
      }
      break;
    }
    default:
      break;
  }
}

/** Typed Gerber plot primitives — plot/Gerber coordinates, one graphic per element. */
export function extractExposureElements(tree: ImageTree, pitch: number): ExposureElement[] {
  const elements: ExposureElement[] = [];
  for (const child of tree.children) {
    collectExposureElement(child, pitch, elements);
  }
  return elements;
}

export function padShapeToPolygon(shape: PadShape): Point[] {
  switch (shape.type) {
    case "circle": {
      const steps = Math.max(24, Math.min(96, Math.ceil(shape.r * 48)));
      const points: Point[] = [];
      for (let i = 0; i < steps; i += 1) {
        const angle = (i / steps) * Math.PI * 2;
        points.push([shape.cx + Math.cos(angle) * shape.r, shape.cy + Math.sin(angle) * shape.r]);
      }
      return points;
    }
    case "rect":
      return rectangleShapeToPolygon({
        type: RECTANGLE,
        x: shape.x,
        y: shape.y,
        xSize: shape.xSize,
        ySize: shape.ySize,
        r: shape.r,
      });
    case "polygon":
      return shape.points;
  }
}

/** Largest contour — used by offset pour fill when a single polygon is required. */
export function pourPrimaryContour(element: PourElement): Point[] {
  if (element.contours.length === 0) {
    return [];
  }
  if (element.contours.length === 1) {
    return element.contours[0];
  }
  return element.contours.reduce((best, contour) =>
    polygonArea(contour) > polygonArea(best) ? contour : best,
  );
}

export function countElementsByKind(elements: ExposureElement[]): Record<ExposureElementKind, number> {
  return elements.reduce(
    (counts, element) => {
      counts[element.kind] += 1;
      return counts;
    },
    { trace: 0, pad: 0, pour: 0 },
  );
}

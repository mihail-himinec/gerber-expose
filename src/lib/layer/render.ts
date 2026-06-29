import type { Point } from "../cam/extractGeometry";
import { plotPolygonsToSvg } from "../cam/extractGeometry";
import type { FlattenedLayer } from "./types";

function closeContour(points: Point[]): Point[] {
  if (points.length < 2) {
    return points;
  }
  const [fx, fy] = points[0];
  const [lx, ly] = points[points.length - 1];
  if (Math.hypot(fx - lx, fy - ly) > 1e-6) {
    return [...points, [fx, fy]];
  }
  return points;
}

function contourPathD(contour: Point[]): string {
  const closed = closeContour(contour);
  return (
    closed.map(([x, y], index) => `${index === 0 ? "M" : "L"}${x} ${y}`).join("") + "Z"
  );
}

function islandPathD(contours: Point[][], evenOdd: boolean): string {
  const d = contours.map((contour) => contourPathD(contour)).join("");
  const rule = evenOdd ? ' fill-rule="evenodd"' : "";
  return `<path d="${d}"${rule} />`;
}

/**
 * Viewer SVG from flattened layer — display only, same geometry as CAM.
 * Coordinates: SVG display space (Y flipped vs plot).
 */
export function renderFlattenedLayerSvg(
  flattened: FlattenedLayer,
  color = "currentColor",
): string {
  if (flattened.islands.length === 0) {
    return "";
  }

  const paths = flattened.islands
    .map((island) => {
      const svgContours = island.contours.map((contour) =>
        plotPolygonsToSvg([contour])[0],
      );
      return islandPathD(svgContours, island.evenOdd);
    })
    .join("\n");

  return `<g fill="${color}" stroke="none" stroke-width="0">${paths}</g>`;
}

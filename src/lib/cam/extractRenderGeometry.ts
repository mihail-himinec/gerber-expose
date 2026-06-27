import type { Element, Root } from "hast";

import { bufferOpenPolyline } from "./clipperGeom";
import type { Point } from "./extractGeometry";

const ARC_STEPS = 16;

type HastNode = Root | Element | { type: string; value?: string };

/** Polygons in SVG display coordinates (same as tracespace renderer output). */
export function extractCopperPolygonsFromRender(root: Element): Point[][] {
  const polygons: Point[][] = [];

  walk(root, (element) => {
    const tag = element.tagName;
    const props = element.properties ?? {};

    if (tag === "circle") {
      const cx = num(props.cx);
      const cy = num(props.cy);
      const r = num(props.r);
      if (r > 0) {
        polygons.push(approximateCircle(cx, cy, r));
      }
      return;
    }

    if (tag === "rect") {
      const x = num(props.x);
      const y = num(props.y);
      const width = num(props.width);
      const height = num(props.height);
      if (width > 0 && height > 0) {
        polygons.push([
          [x, y],
          [x + width, y],
          [x + width, y + height],
          [x, y + height],
        ]);
      }
      return;
    }

    if (tag === "polygon") {
      const points = parsePoints(String(props.points ?? ""));
      if (points.length >= 3) {
        polygons.push(points);
      }
      return;
    }

    if (tag === "path") {
      const d = String(props.d ?? "");
      const strokeWidth = num(props.strokeWidth, 0);
      const fill = String(props.fill ?? "currentColor");
      const isStrokePath = strokeWidth > 0 && (fill === "none" || fill === "transparent");

      if (isStrokePath) {
        appendPathStrokePolygon(d, strokeWidth, polygons);
      } else {
        appendFilledPathPolygons(d, polygons);
      }
    }
  });

  return polygons.filter((poly) => poly.length >= 3);
}

function walk(node: HastNode, visit: (element: Element) => void): void {
  if (!node || typeof node !== "object" || node.type !== "element") {
    return;
  }

  const element = node as Element;
  if (element.tagName === "svg") {
    for (const child of element.children ?? []) {
      if (typeof child !== "string") {
        walk(child, visit);
      }
    }
    return;
  }

  visit(element);

  for (const child of element.children ?? []) {
    if (typeof child !== "string") {
      walk(child, visit);
    }
  }
}

function appendFilledPathPolygons(d: string, polygons: Point[][]): void {
  for (const subpath of parsePathSubpaths(d, { closeOpenSubpaths: true })) {
    if (subpath.length >= 3) {
      polygons.push(subpath);
    }
  }
}

function appendPathStrokePolygon(d: string, width: number, polygons: Point[][]): void {
  for (const subpath of parsePathSubpaths(d, { closeOpenSubpaths: false })) {
    if (subpath.length < 2) {
      continue;
    }

    const half = Math.max(width, 0.01) / 2;
    polygons.push(...bufferOpenPolyline(subpath, half));
  }
}

function parsePathSubpaths(
  d: string,
  options: { closeOpenSubpaths: boolean },
): Point[][] {
  const tokens = d.match(/[MLAZ]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g) ?? [];
  const subpaths: Point[][] = [];
  let current: Point[] = [];
  let i = 0;

  const flushCurrent = (closed: boolean): void => {
    if (current.length < 2) {
      current = [];
      return;
    }

    if (closed) {
      subpaths.push(closePolygon(current));
    } else if (options.closeOpenSubpaths && current.length >= 3) {
      subpaths.push(closePolygon(current));
    } else {
      subpaths.push(current);
    }

    current = [];
  };

  while (i < tokens.length) {
    const token = tokens[i];

    if (token === "M") {
      flushCurrent(false);
      const x = Number(tokens[i + 1]);
      const y = Number(tokens[i + 2]);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        current.push([x, y]);
      }
      i += 3;
      continue;
    }

    if (token === "L") {
      const x = Number(tokens[i + 1]);
      const y = Number(tokens[i + 2]);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        current.push([x, y]);
      }
      i += 3;
      continue;
    }

    if (token === "A") {
      const x = Number(tokens[i + 6]);
      const y = Number(tokens[i + 7]);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        current.push([x, y]);
      }
      i += 8;
      continue;
    }

    if (token === "Z") {
      flushCurrent(true);
      i += 1;
      continue;
    }

    i += 1;
  }

  flushCurrent(false);

  return subpaths;
}

function closePolygon(points: Point[]): Point[] {
  if (points.length < 3) {
    return points;
  }
  const first = points[0];
  const last = points[points.length - 1];
  if (Math.hypot(first[0] - last[0], first[1] - last[1]) > 0.0005) {
    return [...points, first];
  }
  return points;
}

function parsePoints(raw: string): Point[] {
  return raw
    .trim()
    .split(/\s+/)
    .map((pair) => pair.split(",").map(Number) as Point)
    .filter((pair) => pair.length === 2 && pair.every(Number.isFinite));
}

function approximateCircle(cx: number, cy: number, r: number): Point[] {
  const steps = Math.max(16, Math.min(64, Math.ceil(r * ARC_STEPS * 8)));
  const points: Point[] = [];
  for (let step = 0; step < steps; step += 1) {
    const angle = (step / steps) * Math.PI * 2;
    points.push([cx + Math.cos(angle) * r, cy + Math.sin(angle) * r]);
  }
  return points;
}


function num(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function svgPolygonsToPlot(polygons: Point[][]): Point[][] {
  return polygons.map((polygon) => polygon.map(([x, y]) => [x, -y] as Point));
}

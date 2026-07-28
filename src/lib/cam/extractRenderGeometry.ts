import type { Element, Root } from "hast";

import { bufferOpenPolyline, differencePolygons, offsetPolygons, polygonArea } from "./clipperGeom";
import type { Point } from "./extractGeometry";
import { pointInsidePolygon } from "./polygonTopology";

const ARC_STEPS = 16;

type HastNode = Root | Element | { type: string; value?: string };

/** One ink region from tracespace layer render — plot coords, Y-up. */
export interface RenderFillRegion {
  contours: Point[][];
  /** Compound filled paths: holes via even-odd (matches viewer fill-rule). */
  evenOdd: boolean;
  /** Buffered SVG stroke — outline/ring only, not solid interior hatch. */
  strokeFootprint?: boolean;
}

function plotContour(contour: Point[]): Point[] {
  return contour.map(([x, y]) => [x, -y] as Point);
}

function plotContours(contours: Point[][]): Point[][] {
  return contours.map(plotContour);
}

/** WYSIWYG fill regions from layer render SVG — stroke footprints + even-odd pours. */
export function extractFillRegionsFromRender(root: Element): RenderFillRegion[] {
  const fillPathBboxes = collectFillPathBboxes(root);
  const regions: RenderFillRegion[] = [];

  walk(root, (element) => {
    const tag = element.tagName;
    const props = element.properties ?? {};

    if (tag === "circle") {
      const cx = num(props.cx);
      const cy = num(props.cy);
      const r = num(props.r);
      const width = strokeWidth(props);
      const fill = fillMode(props);
      if (r <= 0) {
        return;
      }
      if (width > 0 && (fill === "none" || fill === "transparent")) {
        appendStrokeSubpathFootprint(closePolygon(approximateCircle(cx, cy, r)), width / 2, regions);
      } else {
        regions.push({
          contours: plotContours([approximateCircle(cx, cy, r)]),
          evenOdd: false,
          strokeFootprint: false,
        });
      }
      return;
    }

    if (tag === "rect") {
      const x = num(props.x);
      const y = num(props.y);
      const width = num(props.width);
      const height = num(props.height);
      const radius = Math.max(num(props.rx), num(props.ry));
      if (width > 0 && height > 0) {
        regions.push({
          contours: plotContours([roundedRectContour(x, y, width, height, radius)]),
          evenOdd: false,
          strokeFootprint: false,
        });
      }
      return;
    }

    if (tag === "polygon") {
      const points = parsePoints(String(props.points ?? ""));
      if (points.length >= 3) {
        regions.push({ contours: plotContours([points]), evenOdd: false, strokeFootprint: false });
      }
      return;
    }

    if (tag === "path") {
      appendPathFillRegions(
        dString(props),
        strokeWidth(props),
        fillMode(props),
        fillPathBboxes,
        regions,
      );
    }
  });

  return regions;
}

/** Polygons in plot/Gerber coordinates (Y-up). */
export function extractCopperPolygonsFromRender(root: Element): Point[][] {
  return extractFillRegionsFromRender(root)
    .flatMap((region) => region.contours)
    .filter((poly) => poly.length >= 3);
}

/** SVG <rect> contour honoring corner radius (rx/ry) so rounded pads stay rounded. */
function roundedRectContour(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): Point[] {
  const r = Math.min(radius, width / 2, height / 2);
  if (!(r > 1e-9)) {
    return [
      [x, y],
      [x + width, y],
      [x + width, y + height],
      [x, y + height],
    ];
  }

  const x2 = x + width;
  const y2 = y + height;
  const steps = Math.max(4, Math.min(24, Math.ceil(r * ARC_STEPS * 12)));
  const points: Point[] = [];
  const arc = (cx: number, cy: number, from: number, to: number): void => {
    for (let i = 0; i <= steps; i += 1) {
      const t = from + (to - from) * (i / steps);
      points.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]);
    }
  };
  const HALF_PI = Math.PI / 2;
  arc(x2 - r, y + r, -HALF_PI, 0);
  arc(x2 - r, y2 - r, 0, HALF_PI);
  arc(x + r, y2 - r, HALF_PI, Math.PI);
  arc(x + r, y + r, Math.PI, Math.PI + HALF_PI);
  return points;
}

function dString(props: Record<string, unknown>): string {
  return String(props.d ?? "");
}

function strokeWidth(props: Record<string, unknown>): number {
  return num(props.strokeWidth, 0);
}

function fillMode(props: Record<string, unknown>): string {
  return String(props.fill ?? "currentColor");
}

function appendPathFillRegions(
  d: string,
  width: number,
  fill: string,
  fillPathBboxes: Set<string>,
  regions: RenderFillRegion[],
): void {
  const isStrokePath = width > 0 && (fill === "none" || fill === "transparent");

  if (isStrokePath) {
    if (fillPathBboxes.has(svgPathBBoxKey(d))) {
      return;
    }

    for (const subpath of parsePathSubpaths(d, { closeOpenSubpaths: false })) {
      if (subpath.length < 2) {
        continue;
      }

      const half = Math.max(width, 0.01) / 2;
      appendStrokeSubpathFootprint(subpath, half, regions);
    }
    return;
  }

  const subpaths = parsePathSubpaths(d, { closeOpenSubpaths: true }).filter(
    (subpath) => subpath.length >= 3,
  );
  if (subpaths.length === 0) {
    return;
  }

  regions.push(...subpathsToFillRegions(subpaths));
}

function collectFillPathBboxes(root: Element): Set<string> {
  const keys = new Set<string>();

  walk(root, (element) => {
    if (element.tagName !== "path") {
      return;
    }

    const props = element.properties ?? {};
    const width = strokeWidth(props);
    const fill = fillMode(props);
    if (width > 0 || fill === "none" || fill === "transparent") {
      return;
    }

    keys.add(svgPathBBoxKey(dString(props)));
  });

  return keys;
}

function svgPathBBoxKey(d: string): string {
  const nums = d.match(/[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g)?.map(Number) ?? [];
  if (nums.length < 4) {
    return d;
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = nums[i];
    const y = nums[i + 1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      continue;
    }
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }

  return [minX, maxX, minY, maxY].map((value) => value.toFixed(4)).join("|");
}

/** Split sibling islands; keep even-odd only for nested outer+hole groups. */
function subpathsToFillRegions(subpaths: Point[][]): RenderFillRegion[] {
  const valid = subpaths.filter((subpath) => subpath.length >= 3);
  if (valid.length === 0) {
    return [];
  }
  if (valid.length === 1) {
    return [{ contours: plotContours(valid), evenOdd: false, strokeFootprint: false }];
  }

  const parent = findImmediateContainer(valid);

  function root(index: number): number {
    let current = index;
    while (parent[current] !== -1) {
      current = parent[current];
    }
    return current;
  }

  const groups = new Map<number, number[]>();
  for (let index = 0; index < valid.length; index += 1) {
    const rootIndex = root(index);
    const members = groups.get(rootIndex) ?? [];
    members.push(index);
    groups.set(rootIndex, members);
  }

  const regions: RenderFillRegion[] = [];
  for (const indices of groups.values()) {
    regions.push({
      contours: plotContours(indices.map((index) => valid[index])),
      evenOdd: indices.length > 1,
      strokeFootprint: false,
    });
  }

  return regions;
}

function polygonCentroid(polygon: Point[]): Point {
  let sumX = 0;
  let sumY = 0;
  for (const [x, y] of polygon) {
    sumX += x;
    sumY += y;
  }
  const count = Math.max(polygon.length, 1);
  return [sumX / count, sumY / count];
}

/** Smallest-area container whose interior contains the subpath centroid. */
function findImmediateContainer(subpaths: Point[][]): number[] {
  const parent = new Array<number>(subpaths.length).fill(-1);

  for (let index = 0; index < subpaths.length; index += 1) {
    const centroid = polygonCentroid(subpaths[index]);
    const area = Math.abs(polygonArea(subpaths[index]));
    let bestParent = -1;
    let bestArea = Infinity;

    for (let candidate = 0; candidate < subpaths.length; candidate += 1) {
      if (candidate === index) {
        continue;
      }

      const candidateArea = Math.abs(polygonArea(subpaths[candidate]));
      if (candidateArea <= area) {
        continue;
      }

      if (!pointInsidePolygon(centroid, subpaths[candidate])) {
        continue;
      }

      if (candidateArea < bestArea) {
        bestParent = candidate;
        bestArea = candidateArea;
      }
    }

    parent[index] = bestParent;
  }

  return parent;
}

/** Open SVG stroke subpath — one buffered edge per segment (SVG stroke, not interior fill). */
function appendOpenStrokeSubpathFootprint(
  subpath: Point[],
  half: number,
  regions: RenderFillRegion[],
): void {
  for (let i = 0; i < subpath.length - 1; i += 1) {
    const a = subpath[i];
    const b = subpath[i + 1];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9) {
      continue;
    }
    for (const footprint of bufferOpenPolyline([a, b], half)) {
      if (footprint.length >= 3) {
        regions.push({
          contours: plotContours([footprint]),
          evenOdd: false,
          strokeFootprint: true,
        });
      }
    }
  }
}

/** Closed SVG stroke subpath (…Z) — ring footprint, not solid interior. */
function appendStrokeSubpathFootprint(
  subpath: Point[],
  half: number,
  regions: RenderFillRegion[],
): void {
  if (isClosedSubpath(subpath)) {
    const ringContours = strokeRingContours(subpath, half);
    if (ringContours.length === 0) {
      return;
    }
    regions.push({
      contours: plotContours(ringContours),
      evenOdd: false,
      strokeFootprint: true,
    });
    return;
  }

  appendOpenStrokeSubpathFootprint(subpath, half, regions);
}

function isClosedSubpath(points: Point[]): boolean {
  if (points.length < 3) {
    return false;
  }
  const [fx, fy] = points[0];
  const [lx, ly] = points[points.length - 1];
  return Math.hypot(fx - lx, fy - ly) < 0.0005;
}

function strokeRingContours(subpath: Point[], half: number): Point[][] {
  let loop = subpath;
  const [fx, fy] = loop[0];
  const [lx, ly] = loop[loop.length - 1];
  if (Math.hypot(fx - lx, fy - ly) > 0.0005) {
    loop = [...loop, [fx, fy]];
  }

  const outer = offsetPolygons([loop], half);
  if (outer.length === 0) {
    return [];
  }

  const inner = offsetPolygons([loop], -half);
  if (inner.length === 0) {
    return outer;
  }

  // True ring via boolean difference — not outer+inner even-odd pairing.
  return differencePolygons(outer, inner);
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
      const rx = Number(tokens[i + 1]);
      const ry = Number(tokens[i + 2]);
      const rot = Number(tokens[i + 3]);
      const largeArc = Number(tokens[i + 4]);
      const sweep = Number(tokens[i + 5]);
      const x = Number(tokens[i + 6]);
      const y = Number(tokens[i + 7]);
      if (
        current.length > 0 &&
        Number.isFinite(rx) &&
        Number.isFinite(ry) &&
        Number.isFinite(x) &&
        Number.isFinite(y)
      ) {
        const start = current[current.length - 1];
        for (const point of tessellateSvgArc(start, rx, ry, rot, largeArc, sweep, [x, y])) {
          current.push(point);
        }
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

/** SVG elliptical arc → polyline (W3C endpoint-to-center parameterization). */
function tessellateSvgArc(
  start: Point,
  rx: number,
  ry: number,
  xAxisRotationDeg: number,
  largeArcFlag: number,
  sweepFlag: number,
  end: Point,
): Point[] {
  const [x1, y1] = start;
  const [x2, y2] = end;

  if (Math.hypot(x2 - x1, y2 - y1) < 1e-9 || (rx <= 0 && ry <= 0)) {
    return [end];
  }

  if (rx <= 0) {
    rx = Math.abs(rx);
  }
  if (ry <= 0) {
    ry = Math.abs(ry);
  }

  const phi = (xAxisRotationDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);

  const dx2 = (x1 - x2) / 2;
  const dy2 = (y1 - y2) / 2;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  rx = Math.abs(rx);
  ry = Math.abs(ry);
  let rxSq = rx * rx;
  let rySq = ry * ry;
  const x1pSq = x1p * x1p;
  const y1pSq = y1p * y1p;

  const lambda = x1pSq / rxSq + y1pSq / rySq;
  if (lambda > 1) {
    const scale = Math.sqrt(lambda);
    rx *= scale;
    ry *= scale;
    rxSq = rx * rx;
    rySq = ry * ry;
  }

  const sign = largeArcFlag === sweepFlag ? -1 : 1;
  const num = rxSq * rySq - rxSq * y1pSq - rySq * x1pSq;
  const den = rxSq * y1pSq + rySq * x1pSq;
  const coef = den === 0 ? 0 : sign * Math.sqrt(Math.max(0, num / den));
  const cxp = (coef * (rx * y1p)) / ry;
  const cyp = (coef * (-ry * x1p)) / rx;

  const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;

  const angleBetween = (ux: number, uy: number, vx: number, vy: number): number => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    let angle = Math.acos(Math.min(1, Math.max(-1, dot / Math.max(len, 1e-12))));
    if (ux * vy - uy * vx < 0) {
      angle = -angle;
    }
    return angle;
  };

  const theta1 = angleBetween(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let delta = angleBetween(
    (x1p - cxp) / rx,
    (y1p - cyp) / ry,
    (-x1p - cxp) / rx,
    (-y1p - cyp) / ry,
  );

  if (sweepFlag === 0 && delta > 0) {
    delta -= Math.PI * 2;
  } else if (sweepFlag === 1 && delta < 0) {
    delta += Math.PI * 2;
  }

  const arcLen = Math.abs(delta) * Math.max(rx, ry);
  const steps = Math.max(4, Math.ceil((arcLen / Math.max(rx, ry)) * ARC_STEPS));
  const points: Point[] = [];

  for (let step = 1; step <= steps; step += 1) {
    const angle = theta1 + (delta * step) / steps;
    const x = cx + rx * Math.cos(phi) * Math.cos(angle) - ry * Math.sin(phi) * Math.sin(angle);
    const y = cy + rx * Math.sin(phi) * Math.cos(angle) + ry * Math.cos(phi) * Math.sin(angle);
    points.push([x, y]);
  }

  return points;
}


function num(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function svgPolygonsToPlot(polygons: Point[][]): Point[][] {
  return plotContours(polygons);
}

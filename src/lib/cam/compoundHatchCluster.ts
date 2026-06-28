import { polygonArea } from "./clipperGeom";
import { boundingBox, polygonMinDimension, type Point } from "./extractGeometry";
import { pointInsidePolygon } from "./polygonTopology";

/** Cluster stroke footprints that form holes (O, silk frame…) vs trace junctions. */
export function clusterCompoundHatchContours(contours: Point[][]): Point[][][] {
  const valid = contours.filter((contour) => contour.length >= 3);
  if (valid.length <= 1) {
    return valid.map((contour) => [contour]);
  }

  const uf = new UnionFind(valid.length);
  for (let i = 0; i < valid.length; i += 1) {
    for (let j = i + 1; j < valid.length; j += 1) {
      if (pairFormsCompoundHole(valid[i], valid[j])) {
        uf.union(i, j);
      }
    }
  }

  const clusters = new Map<number, Point[][]>();
  for (let i = 0; i < valid.length; i += 1) {
    const root = uf.find(i);
    const list = clusters.get(root) ?? [];
    list.push(valid[i]);
    clusters.set(root, list);
  }

  return [...clusters.values()];
}

class UnionFind {
  private parent: number[];

  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, index) => index);
  }

  find(index: number): number {
    let root = index;
    while (this.parent[root] !== root) {
      root = this.parent[root];
    }

    let current = index;
    while (this.parent[current] !== root) {
      const next = this.parent[current];
      this.parent[current] = root;
      current = next;
    }

    return root;
  }

  union(a: number, b: number): void {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA !== rootB) {
      this.parent[rootB] = rootA;
    }
  }
}

function bboxesOverlap(a: Point[], b: Point[]): boolean {
  const bbA = boundingBox([a]);
  const bbB = boundingBox([b]);
  return (
    bbA.minX <= bbB.maxX &&
    bbB.minX <= bbA.maxX &&
    bbA.minY <= bbB.maxY &&
    bbB.minY <= bbA.maxY
  );
}

function overlapBBoxCenter(a: Point[], b: Point[]): Point {
  const bbA = boundingBox([a]);
  const bbB = boundingBox([b]);
  return [
    (Math.max(bbA.minX, bbB.minX) + Math.min(bbA.maxX, bbB.maxX)) / 2,
    (Math.max(bbA.minY, bbB.minY) + Math.min(bbA.maxY, bbB.maxY)) / 2,
  ];
}

function bboxContained(inner: Point[], outer: Point[], margin = 0): boolean {
  const innerBox = boundingBox([inner]);
  const outerBox = boundingBox([outer]);
  return (
    innerBox.minX >= outerBox.minX - margin &&
    innerBox.maxX <= outerBox.maxX + margin &&
    innerBox.minY >= outerBox.minY - margin &&
    innerBox.maxY <= outerBox.maxY + margin
  );
}

function bboxesNear(a: Point[], b: Point[], maxGap: number): boolean {
  const bbA = boundingBox([a]);
  const bbB = boundingBox([b]);
  const gapX = Math.max(0, Math.max(bbA.minX - bbB.maxX, bbB.minX - bbA.maxX));
  const gapY = Math.max(0, Math.max(bbA.minY - bbB.maxY, bbB.minY - bbA.maxY));
  if (gapX === 0 && gapY === 0) {
    return true;
  }
  return Math.hypot(gapX, gapY) <= maxGap;
}

/** Overlap bbox contains a point inside both footprints (C cross, Y junction). */
function hasDoubleOverlap(a: Point[], b: Point[]): boolean {
  if (!bboxesOverlap(a, b)) {
    return false;
  }

  const bbA = boundingBox([a]);
  const bbB = boundingBox([b]);
  const minX = Math.max(bbA.minX, bbB.minX);
  const maxX = Math.min(bbA.maxX, bbB.maxX);
  const minY = Math.max(bbA.minY, bbB.minY);
  const maxY = Math.min(bbA.maxY, bbB.maxY);
  const steps = 8;

  for (let i = 0; i <= steps; i += 1) {
    for (let j = 0; j <= steps; j += 1) {
      const x = minX + ((maxX - minX) * i) / steps;
      const y = minY + ((maxY - minY) * j) / steps;
      if (pointInsidePolygon([x, y], a) && pointInsidePolygon([x, y], b)) {
        return true;
      }
    }
  }

  return false;
}

/** Inner ring fully inside outer (a, silk frame, nested rects). */
function isNestedRing(inner: Point[], outer: Point[]): boolean {
  if (!bboxContained(inner, outer, 0.001)) {
    return false;
  }

  const innerBox = boundingBox([inner]);
  const cx = (innerBox.minX + innerBox.maxX) / 2;
  const cy = (innerBox.minY + innerBox.maxY) / 2;
  if (!pointInsidePolygon([cx, cy], outer)) {
    return false;
  }

  const innerArea = polygonArea(inner);
  const outerArea = polygonArea(outer);
  return innerArea > 0 && outerArea > 0 && innerArea < outerArea * 0.55;
}

/** Letter O — bboxes overlap but stroke center void lies outside both footprints. */
function isGapSeparatedPair(a: Point[], b: Point[]): boolean {
  if (!bboxesOverlap(a, b) || hasDoubleOverlap(a, b)) {
    return false;
  }
  const mid = overlapBBoxCenter(a, b);
  return !pointInsidePolygon(mid, a) && !pointInsidePolygon(mid, b);
}

function pairFormsCompoundHole(a: Point[], b: Point[]): boolean {
  if (isNestedRing(a, b) || isNestedRing(b, a)) {
    return true;
  }
  if (hasDoubleOverlap(a, b)) {
    return false;
  }
  if (!bboxesOverlap(a, b)) {
    const strokeWidth = Math.min(polygonMinDimension(a), polygonMinDimension(b));
    return bboxesNear(a, b, strokeWidth * 4);
  }
  if (isGapSeparatedPair(a, b)) {
    return true;
  }
  return false;
}

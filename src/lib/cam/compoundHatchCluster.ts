import { polygonArea } from "./clipperGeom";
import { boundingBox, polygonMinDimension, type Point } from "./extractGeometry";
import { pointInsidePolygon } from "./polygonTopology";

export type HatchClusterMode = "single" | "evenOdd" | "merge";

export interface HatchCluster {
  contours: Point[][];
  mode: HatchClusterMode;
}

/** Partition one Gerber graphic into even-odd holes, junction merge, or single fills. */
export function partitionGraphicHatchClusters(contours: Point[][]): HatchCluster[] {
  const valid = contours.filter((contour) => contour.length >= 3);
  if (valid.length <= 1) {
    return valid.map((contour) => ({ contours: [contour], mode: "single" }));
  }

  const compoundUf = new UnionFind(valid.length);
  for (let i = 0; i < valid.length; i += 1) {
    for (let j = i + 1; j < valid.length; j += 1) {
      if (pairFormsCompoundHole(valid[i], valid[j])) {
        compoundUf.union(i, j);
      }
    }
  }

  const compoundByRoot = new Map<number, number[]>();
  for (let i = 0; i < valid.length; i += 1) {
    const root = compoundUf.find(i);
    const list = compoundByRoot.get(root) ?? [];
    list.push(i);
    compoundByRoot.set(root, list);
  }

  const result: HatchCluster[] = [];
  const inCompoundEvenOdd = new Set<number>();

  for (const indices of compoundByRoot.values()) {
    if (indices.length >= 2 && clusterQualifiesForEvenOdd(indices.map((index) => valid[index]))) {
      result.push({
        contours: indices.map((index) => valid[index]),
        mode: "evenOdd",
      });
      for (const index of indices) {
        inCompoundEvenOdd.add(index);
      }
    }
  }

  const remainingIndices = valid.map((_, index) => index).filter((index) => !inCompoundEvenOdd.has(index));
  if (remainingIndices.length === 0) {
    return result;
  }

  const mergeUf = new UnionFind(valid.length);
  for (let a = 0; a < remainingIndices.length; a += 1) {
    for (let b = a + 1; b < remainingIndices.length; b += 1) {
      const i = remainingIndices[a];
      const j = remainingIndices[b];
      if (pairShouldMergeForHatch(valid[i], valid[j])) {
        mergeUf.union(i, j);
      }
    }
  }

  const mergeByRoot = new Map<number, number[]>();
  for (const index of remainingIndices) {
    const root = mergeUf.find(index);
    const list = mergeByRoot.get(root) ?? [];
    list.push(index);
    mergeByRoot.set(root, list);
  }

  for (const indices of mergeByRoot.values()) {
    const contours = indices.map((index) => valid[index]);
    if (contours.length >= 2 && clusterQualifiesForMerge(contours)) {
      result.push({ contours, mode: "merge" });
    } else {
      for (const contour of contours) {
        result.push({ contours: [contour], mode: "single" });
      }
    }
  }

  return result;
}

/** @deprecated Use partitionGraphicHatchClusters */
export function clusterCompoundHatchContours(contours: Point[][]): Point[][][] {
  return partitionGraphicHatchClusters(contours).map((cluster) => cluster.contours);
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

function bboxCenter(contour: Point[]): Point {
  const bb = boundingBox([contour]);
  return [(bb.minX + bb.maxX) / 2, (bb.minY + bb.maxY) / 2];
}

/** Even-odd only for explicit hole pairs — never transitive "nearby stroke" chains. */
function clusterQualifiesForEvenOdd(contours: Point[][]): boolean {
  if (contours.length > 4) {
    return false;
  }

  for (let i = 0; i < contours.length; i += 1) {
    for (let j = i + 1; j < contours.length; j += 1) {
      const a = contours[i];
      const b = contours[j];
      if (!pairFormsCompoundHole(a, b)) {
        return false;
      }
      if (bboxesOverlap(a, b)) {
        const mid = overlapBBoxCenter(a, b);
        if (
          pointInsidePolygon(mid, a) &&
          pointInsidePolygon(mid, b) &&
          !isInsetSolidFramePair(a, b)
        ) {
          return false;
        }
      }
    }
  }

  return true;
}

function pairShouldMergeForHatch(a: Point[], b: Point[]): boolean {
  if (pairFormsCompoundHole(a, b)) {
    return false;
  }
  if (!hasDoubleOverlap(a, b)) {
    return false;
  }

  const areaA = polygonArea(a);
  const areaB = polygonArea(b);
  const maxArea = Math.max(areaA, areaB);
  if (maxArea <= 0) {
    return false;
  }

  // Junction arms (+, Y) — similar stroke footprints. Skip frame side + label pairs.
  return Math.min(areaA, areaB) / maxArea > 0.45;
}

/** Merge only small junction groups — avoid filling entire component graphics. */
function clusterQualifiesForMerge(contours: Point[][]): boolean {
  if (contours.length < 2 || contours.length > 4) {
    return false;
  }

  for (let i = 0; i < contours.length; i += 1) {
    for (let j = i + 1; j < contours.length; j += 1) {
      if (!pairShouldMergeForHatch(contours[i], contours[j])) {
        return false;
      }
    }
  }

  return true;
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

/** Silk outline — outer/inner inset rectangles (center inside both → even-odd ring). */
function isInsetSolidFramePair(a: Point[], b: Point[]): boolean {
  const areaA = polygonArea(a);
  const areaB = polygonArea(b);
  const inner = areaA < areaB ? a : b;
  const outer = areaA < areaB ? b : a;
  const innerArea = Math.min(areaA, areaB);
  const outerArea = Math.max(areaA, areaB);
  if (innerArea <= 0 || outerArea <= 0) {
    return false;
  }

  const ratio = innerArea / outerArea;
  if (ratio <= 0.45 || ratio > 0.9999) {
    return false;
  }

  const strokeWidth = Math.min(polygonMinDimension(inner), polygonMinDimension(outer));
  if (!bboxContained(inner, outer, Math.max(strokeWidth * 0.6, 0.01))) {
    return false;
  }

  const innerBox = boundingBox([inner]);
  const outerBox = boundingBox([outer]);
  const insetX = outerBox.maxX - outerBox.minX - (innerBox.maxX - innerBox.minX);
  const insetY = outerBox.maxY - outerBox.minY - (innerBox.maxY - innerBox.minY);
  if (insetX < 0.01 || insetY < 0.01) {
    return false;
  }

  const ic = bboxCenter(inner);
  const oc = bboxCenter(outer);
  const maxDim = Math.max(outerBox.maxX - outerBox.minX, outerBox.maxY - outerBox.minY);
  if (Math.hypot(ic[0] - oc[0], ic[1] - oc[1]) > maxDim * 0.12) {
    return false;
  }

  const mid = overlapBBoxCenter(inner, outer);
  if (!pointInsidePolygon(mid, inner) || !pointInsidePolygon(mid, outer)) {
    return false;
  }

  // Thin inset (ESP-01): ratio≈0.9+. Thicker wall: ratio down to ~0.45 with symmetric inset.
  if (ratio >= 0.75) {
    return true;
  }

  const minInset = Math.min(insetX, insetY);
  return minInset >= maxDim * 0.04 && Math.abs(insetX - insetY) <= maxDim * 0.08;
}

/** Silk/component outline — nested rects whose overlap is the frame ring, not a stroke cross. */
function isConcentricFramePair(a: Point[], b: Point[]): boolean {
  if (isInsetSolidFramePair(a, b)) {
    return true;
  }

  const areaA = polygonArea(a);
  const areaB = polygonArea(b);
  const inner = areaA < areaB ? a : b;
  const outer = areaA < areaB ? b : a;
  const innerArea = Math.min(areaA, areaB);
  const outerArea = Math.max(areaA, areaB);
  if (innerArea <= 0 || outerArea <= 0) {
    return false;
  }

  const ratio = innerArea / outerArea;
  if (ratio <= 0.08 || ratio >= 0.88) {
    return false;
  }

  const strokeWidth = Math.min(polygonMinDimension(inner), polygonMinDimension(outer));
  if (!bboxContained(inner, outer, Math.max(strokeWidth * 0.6, 0.01))) {
    return false;
  }

  const innerBox = boundingBox([inner]);
  const outerBox = boundingBox([outer]);
  const ic: Point = [(innerBox.minX + innerBox.maxX) / 2, (innerBox.minY + innerBox.maxY) / 2];
  const oc: Point = [(outerBox.minX + outerBox.maxX) / 2, (outerBox.minY + outerBox.maxY) / 2];
  const maxDim = Math.max(outerBox.maxX - outerBox.minX, outerBox.maxY - outerBox.minY);
  if (Math.hypot(ic[0] - oc[0], ic[1] - oc[1]) > maxDim * 0.12) {
    return false;
  }

  const mid = overlapBBoxCenter(inner, outer);
  return !pointInsidePolygon(mid, inner) && !pointInsidePolygon(mid, outer);
}

/** Inner ring fully inside outer (a, small counters). */
function isNestedRing(inner: Point[], outer: Point[]): boolean {
  if (isConcentricFramePair(inner, outer)) {
    return false;
  }

  if (!bboxContained(inner, outer, 0.001)) {
    return false;
  }

  if (hasDoubleOverlap(inner, outer)) {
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
  return innerArea > 0 && outerArea > 0 && innerArea < outerArea * 0.35;
}

/** Letter O counter — overlap center outside both strokes, centroids on opposite sides of hole. */
function isGapSeparatedPair(a: Point[], b: Point[]): boolean {
  if (!bboxesOverlap(a, b) || hasDoubleOverlap(a, b)) {
    return false;
  }
  const mid = overlapBBoxCenter(a, b);
  if (pointInsidePolygon(mid, a) || pointInsidePolygon(mid, b)) {
    return false;
  }

  const centerA = bboxCenter(a);
  const centerB = bboxCenter(b);
  const va: Point = [centerA[0] - mid[0], centerA[1] - mid[1]];
  const vb: Point = [centerB[0] - mid[0], centerB[1] - mid[1]];
  // V/A openings: both centroids on the same side of the gap (dot > 0). O/e hole: opposite sides.
  return va[0] * vb[0] + va[1] * vb[1] < 0;
}

function pairFormsCompoundHole(a: Point[], b: Point[]): boolean {
  if (isConcentricFramePair(a, b)) {
    return true;
  }
  if (isNestedRing(a, b) || isNestedRing(b, a)) {
    return true;
  }
  if (isGapSeparatedPair(a, b)) {
    return true;
  }
  return false;
}

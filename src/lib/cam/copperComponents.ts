import { intersectPolygons, offsetPolygons, unionPolygons } from "./clipperGeom";
import { boundingBox, type Point } from "./extractGeometry";

export interface FootprintItem<T> {
  data: T;
  contours: Point[][];
}

export interface FootprintComponent<T> {
  items: T[];
  /** Unioned component boundary — outers + holes from Clipper. */
  contours: Point[][];
}

export interface ComponentOptions {
  /** Inflation for the overlap test only — merges corridors touching end-to-end. */
  touchMargin?: number;
  /** Morphological close inside a component — bridges zero-width pinch necks at
   *  butt joints that the kerf inset would otherwise tear apart again. */
  heal?: number;
}

interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function boxesOverlap(a: BBox, b: BBox, margin: number): boolean {
  return (
    a.minX - margin <= b.maxX &&
    b.minX - margin <= a.maxX &&
    a.minY - margin <= b.maxY &&
    b.minY - margin <= a.maxY
  );
}

function footprintsTouch(a: Point[][], b: Point[][], margin: number): boolean {
  const aTest = margin > 0 ? offsetPolygons(a, margin) : a;
  for (const pa of aTest) {
    for (const pb of b) {
      if (intersectPolygons([pa], [pb]).length > 0) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Group overlapping copper footprints into connected components and union each.
 * Traces meeting at a Y/T junction, pads touching traces — one component = one
 * island, so concentric inset fills the joint interior instead of leaving gaps
 * (replaces junction-hub circles) or double-burning the overlap.
 */
export function connectedFootprintComponents<T>(
  items: FootprintItem<T>[],
  options: ComponentOptions = {},
): FootprintComponent<T>[] {
  const touchMargin = options.touchMargin ?? 0;
  const heal = options.heal ?? 0;
  const n = items.length;
  if (n === 0) {
    return [];
  }

  const boxes: BBox[] = items.map((item) => boundingBox(item.contours));
  const parent = items.map((_, i) => i);

  const find = (i: number): number => {
    let root = i;
    while (parent[root] !== root) {
      root = parent[root];
    }
    while (parent[i] !== root) {
      const next = parent[i];
      parent[i] = root;
      i = next;
    }
    return root;
  };
  const union = (a: number, b: number): void => {
    parent[find(a)] = find(b);
  };

  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      if (find(i) === find(j)) {
        continue;
      }
      if (!boxesOverlap(boxes[i], boxes[j], touchMargin)) {
        continue;
      }
      if (footprintsTouch(items[i].contours, items[j].contours, touchMargin)) {
        union(i, j);
      }
    }
  }

  const groups = new Map<number, FootprintItem<T>[]>();
  for (let i = 0; i < n; i += 1) {
    const root = find(i);
    const group = groups.get(root) ?? [];
    group.push(items[i]);
    groups.set(root, group);
  }

  return [...groups.values()].map((group) => {
    const allContours = group.flatMap((item) => item.contours.filter((c) => c.length >= 3));
    let merged = group.length === 1 ? allContours : unionPolygons(allContours);
    if (heal > 0 && merged.length > 0) {
      // Close pinch necks between touching pieces — safe inside one component.
      const healed = offsetPolygons(offsetPolygons(merged, heal), -heal);
      if (healed.length > 0) {
        merged = healed;
      }
    }
    return {
      items: group.map((item) => item.data),
      contours: merged,
    };
  });
}

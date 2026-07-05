import { IMAGE_SHAPE, type ImageTree } from "@tracespace/plotter";

/** One Excellon hit in plot/Gerber coordinates (Y-up). */
export interface DrillHit {
  x: number;
  y: number;
  /** Hole radius in source units. */
  r: number;
}

export function extractDrillHits(tree: ImageTree): DrillHit[] {
  const hits: DrillHit[] = [];

  for (const child of tree.children) {
    if (child.type !== IMAGE_SHAPE) {
      continue;
    }
    const { shape } = child;
    if (shape.type === "circle" && shape.r > 0) {
      hits.push({ x: shape.cx, y: shape.cy, r: shape.r });
    }
  }

  return hits;
}

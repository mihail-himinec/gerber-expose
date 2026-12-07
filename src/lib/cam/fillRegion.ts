import type { Point } from "./extractGeometry";

/** One ink region in plot coords (Y-up) — from flattened board model islands. */
export interface RenderFillRegion {
  contours: Point[][];
  /** Compound filled paths: holes via even-odd. */
  evenOdd: boolean;
  /** Buffered stroke corridor — outline/ring only, not solid interior hatch. */
  strokeFootprint?: boolean;
}

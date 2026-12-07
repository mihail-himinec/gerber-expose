import type { GerberTree } from "../gerber/own/parseTypes";
import type { ImageTree } from "../gerber/own/plotTypes";

import type { ExposureElement } from "../cam/exposureElements";
import type { Point } from "../cam/extractGeometry";

/** Gerber LPD/LPC state for pour layers (EasyEDA, KiCad). */
export interface LayerPolarity {
  usesClear: boolean;
  /**
   * Precomputed union(LPD) − union(LPC), plot coords, Y-up.
   * Null asks flatten to compose the pour in the kernel.
   */
  composedPour: Point[][] | null;
}

/**
 * Canonical vector geometry for one Gerber layer.
 * Built from parse + plot trees — single source for CAM and viewer.
 */
export interface LayerModel {
  layerId: string;
  parseTree: GerberTree;
  plotTree: ImageTree;
  /** Flashes, strokes, pours in plot order. */
  elements: ExposureElement[];
  polarity: LayerPolarity;
}

/** One filled island after flatten — hatch/engrave input. */
export interface FlattenedIsland {
  contours: Point[][];
  /** Multiple contours from one Gerber graphic (O, pour holes). */
  evenOdd: boolean;
  source: "pour" | "trace" | "pad" | "shape";
  /** Gerber stroke width for stroke-only layers (outline). */
  strokeWidth?: number;
}

export interface FlattenedLayer {
  islands: FlattenedIsland[];
  bounds: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  };
  /** Draw centerlines with stroke only — no fill (board outline). */
  strokeOnly?: boolean;
}

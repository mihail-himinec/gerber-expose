import type { GerberTree } from "@tracespace/parser";
import type { ImageTree } from "@tracespace/plotter";

import type { ExposureElement } from "../cam/exposureElements";
import type { Point } from "../cam/extractGeometry";

/** Gerber LPD/LPC state for pour layers (EasyEDA, KiCad). */
export interface LayerPolarity {
  usesClear: boolean;
  /** Union(LPD regions) − union(LPC regions); plot coords, Y-up. */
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

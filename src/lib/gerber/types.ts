import type { FlattenedLayer } from "../layer";
import type { GerberTree } from "./own/parseTypes";
import type { ImagePath, ImageRegion, ImageTree, SizeEnvelope } from "./own/plotTypes";

/** Coordinate units declared (or inferred) for the Gerber set. */
export type SourceUnits = "mm" | "in";

/** Layer kind inferred from the Gerber filename. */
export type LayerType =
  | "copper"
  | "soldermask"
  | "silkscreen"
  | "solderpaste"
  | "drill"
  | "outline"
  | "drawing"
  | null;

/** Board side inferred from the Gerber filename. */
export type LayerSide = "top" | "bottom" | "inner" | "all" | null;

export interface Layer {
  id: string;
  filename: string;
  type: LayerType;
  side: LayerSide;
}

export interface ReadResult {
  layers: Layer[];
  parseTreesById: Record<string, GerberTree>;
}

interface BoardShape {
  size: SizeEnvelope;
  regions: ImageRegion[];
  openPaths: ImagePath[];
  failureReason?: "missingOutlineLayer" | "noPathsInOutlineLayer" | "noClosedRegionsFound";
}

export interface PlotResult {
  layers: Layer[];
  plotTreesById: Record<string, ImageTree>;
  boardShape: BoardShape;
}

export interface GerberProject {
  readResult: ReadResult;
  plotResult: PlotResult;
  layerRenderContent: Record<string, string>;
  layerSvgs: Record<string, string>;
  boardTopSvg: string;
  boardBottomSvg: string;
  /** Per-layer vector geometry for canvas viewer (plot coords). */
  flattenedLayersById: Record<string, FlattenedLayer>;
  viewBox: [number, number, number, number];
  sourceUnits: SourceUnits;
}

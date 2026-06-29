import type {
  Layer,
  PlotResult,
  ReadResult,
  RenderBoardResult,
  RenderLayersResult,
} from "@tracespace/core";

import type { FlattenedLayer } from "../layer";
import type { SourceUnits } from "./sourceUnits";

export interface GerberProject {
  readResult: ReadResult;
  plotResult: PlotResult;
  renderLayersResult: RenderLayersResult;
  boardResult: RenderBoardResult;
  layerRenderContent: Record<string, string>;
  layerSvgs: Record<string, string>;
  boardTopSvg: string;
  boardBottomSvg: string;
  /** Per-layer vector geometry for canvas viewer (plot coords). */
  flattenedLayersById: Record<string, FlattenedLayer>;
  viewBox: [number, number, number, number];
  sourceUnits: SourceUnits;
}

export type { Layer };

export const COPPER_TYPES = new Set(["copper"]);

import type {
  Layer,
  PlotResult,
  ReadResult,
  RenderBoardResult,
  RenderLayersResult,
} from "@tracespace/core";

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
  viewBox: [number, number, number, number];
  sourceUnits: SourceUnits;
}

export type { Layer };

export const COPPER_TYPES = new Set(["copper"]);

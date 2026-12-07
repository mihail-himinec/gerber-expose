import type { ExposurePlan, ExposurePlanSettings } from "./exposure";
import type { MachineTool } from "../machine/types";
import type { Layer, PlotResult, ReadResult } from "../gerber/types";
import type { SourceUnits } from "../gerber/sourceUnits";

export type PlanCamKind = "exposure" | "drill" | "outline";

export interface PlanCamPayload {
  kind: PlanCamKind;
  layerId: string;
  viewBox: [number, number, number, number];
  sourceUnits: SourceUnits;
  settings: Partial<ExposurePlanSettings> & { tool?: MachineTool };
  layers: Layer[];
  plotResult: PlotResult;
  readResult?: ReadResult;
  mirrorX?: boolean;
}

export type PlanCamRequestMessage = {
  type: "plan";
  requestId: number;
  payload: PlanCamPayload;
};

export type PlanCamResponseMessage =
  | { type: "result"; requestId: number; plan: ExposurePlan }
  | { type: "error"; requestId: number; message: string };

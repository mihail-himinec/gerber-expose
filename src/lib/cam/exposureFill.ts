import type { HatchSegment } from "./hatch";
import type { EngraveChain } from "./serpentine";
import type { CamMesh } from "./boardPlan";

/** Shared hatch/offset/clear fill result — produced by board-model CAM only. */
export interface ExposureFillResult {
  segments: HatchSegment[];
  /** Toolpaths in plot/Gerber coordinates (Y-up). */
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
  concentricRegions: number;
  serpentineRegions: number;
  gapFillRegions: number;
  traceRegions: number;
  regionCount: number;
  ringCount: number;
  elementCounts: Record<"trace" | "pad" | "pour", number>;
  /** Present when the hatch ran inside the board kernel. */
  mesh?: CamMesh;
}

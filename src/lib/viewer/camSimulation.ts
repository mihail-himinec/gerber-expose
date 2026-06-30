import type { EngravePathIndex } from "./camEngravePath";
import type { CamCanvasDrawOptions } from "./camCanvas";
import { drawCamSimulationFrame, resetCamSimulationBurn } from "./camCanvas";

export { buildEngravePathIndex, engravePathLength } from "./camEngravePath";

/** Progressive burn preview — incremental layer, smooth at 60 fps. */
export function drawCamSimulation(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  options: CamCanvasDrawOptions,
  pathIndex: EngravePathIndex,
  traveled: number,
  showHead = true,
): void {
  drawCamSimulationFrame(canvas, cssWidth, cssHeight, options, pathIndex, traveled, showHead);
}

export function resetCamSimulation(canvas: HTMLCanvasElement | null): void {
  if (canvas) {
    resetCamSimulationBurn(canvas);
  }
}

import type { EngraveChain } from "../cam/serpentine";

import type { CamCanvasDrawOptions } from "./camCanvas";
import { drawCamOverlayPartial } from "./camCanvas";

/** Total G1 travel length in source/plot units (matches display chains). */
export function engravePathLength(chains: EngraveChain[]): number {
  let length = 0;
  for (const chain of chains) {
    const { points } = chain;
    for (let i = 1; i < points.length; i += 1) {
      const [x1, y1] = points[i - 1];
      const [x2, y2] = points[i];
      length += Math.hypot(x2 - x1, y2 - y1);
    }
  }
  return length;
}

/** Progressive burn preview — same spot width as static hatch overlay. */
export function drawCamSimulation(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  options: CamCanvasDrawOptions,
  progress: number,
): void {
  const total = engravePathLength(options.chains);
  const traveled = total * Math.min(1, Math.max(0, progress));
  drawCamOverlayPartial(canvas, cssWidth, cssHeight, options, traveled, true);
}

import type { Point } from "./extractGeometry";
import { simplifyRdp } from "./simplifyPolygon";
import type { EngraveChain } from "./serpentine";

/** Closed toolpath along region boundary — cleans scanline hatch stair-steps. */
export function outlineChainsFromContours(contours: Point[][], pitch: number): EngraveChain[] {
  const epsilon = Math.max(pitch * 0.06, 1e-6);
  const chains: EngraveChain[] = [];

  for (const contour of contours) {
    if (contour.length < 3) {
      continue;
    }

    let loop = contour;
    const [fx, fy] = loop[0];
    const [lx, ly] = loop[loop.length - 1];
    if (Math.hypot(fx - lx, fy - ly) > 0.0005) {
      loop = [...loop, [fx, fy]];
    }

    const simplified = simplifyRdp(loop, epsilon, true);
    const points = simplified.length >= 3 ? simplified : loop;
    chains.push({
      points: points.map(([x, y]) => [x, y] as [number, number]),
    });
  }

  return chains;
}

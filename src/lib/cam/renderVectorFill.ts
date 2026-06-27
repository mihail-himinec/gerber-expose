import type { Element } from "hast";

import { generateConcentricFill } from "./concentric";
import { extractCopperPolygonsFromRender } from "./extractRenderGeometry";
import { boundingBox } from "./extractGeometry";
import { resolveRegionStrategy } from "./fillStrategy";
import { generateHatch, type HatchSegment } from "./hatch";
import { decomposeRegionAtNecks } from "./regionDecompose";
import type { EngraveChain } from "./serpentine";
import { buildSerpentineChains } from "./serpentine";

export interface VectorFillResult {
  segments: HatchSegment[];
  chains: EngraveChain[];
  travelSegments: HatchSegment[];
  concentricRegions: number;
  rasterRegions: number;
  primitiveCount: number;
}

/** Per-primitive vector fill from tracespace render — concentric rings, no global scanlines. */
export function buildRenderVectorFill(
  render: Element,
  pitch: number,
  spotRadius: number,
  margin: number,
): VectorFillResult {
  const polygons = extractCopperPolygonsFromRender(render);
  const allChains: EngraveChain[] = [];
  const allTravel: HatchSegment[] = [];
  const allRasterSegments: HatchSegment[] = [];
  let concentricRegions = 0;
  let rasterRegions = 0;

  for (const polygon of polygons) {
    const parts = decomposeRegionAtNecks(polygon, pitch);

    for (const part of parts) {
      const strategy = resolveRegionStrategy(part, "auto", pitch);

      if (strategy === "concentric") {
        const { ringGroups } = generateConcentricFill(part, {
          pitch,
          margin,
          spotRadius,
        });
        const partChains = ringGroups.flat();
        if (partChains.length > 0) {
          concentricRegions += 1;
          allChains.push(...partChains);
        }
      } else {
        const bbox = boundingBox([part]);
        const segments = generateHatch([part], bbox, {
          linePitch: pitch,
          margin: 0,
          union: false,
        });
        if (segments.length > 0) {
          rasterRegions += 1;
          allRasterSegments.push(...segments);
        }
      }
    }
  }

  const bridgeGap = Math.max(spotRadius * 0.85, pitch * 0.35);
  const { chains: rasterChains, travelSegments: rasterTravel } = buildSerpentineChains(
    allRasterSegments,
    pitch,
    bridgeGap,
  );

  return {
    segments: allRasterSegments,
    chains: [...allChains, ...rasterChains],
    travelSegments: [...allTravel, ...rasterTravel],
    concentricRegions,
    rasterRegions,
    primitiveCount: polygons.length,
  };
}

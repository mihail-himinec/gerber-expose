import { read, plot, renderLayers } from "@tracespace/core";
import type { Element } from "hast";

import { extractFillRegionsFromRender } from "../src/lib/cam/extractRenderGeometry.ts";
import { buildHatchExposureFill } from "../src/lib/cam/exposureFillHatch.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { boundingBox, polygonMinDimension } from "../src/lib/cam/extractGeometry.ts";
import { generateHatch } from "../src/lib/cam/hatch.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";

// Simulate a closed stroke circle like tracespace renders
const cx = 1.0;
const cy = -1.0;
const r = 0.05;
const strokeWidth = 0.005;
const steps = 32;
const points: [number, number][] = [];
for (let i = 0; i <= steps; i += 1) {
  const angle = (i / steps) * Math.PI * 2;
  points.push([cx + Math.cos(angle) * r, cy + Math.sin(angle) * r]);
}

const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.45), "in");
const params = buildExposureCamParams(pitch, mmToSourceUnits(0.1, "in"));

// Manual ring region like extractRenderGeometry produces
import { offsetPolygons } from "../src/lib/cam/clipperGeom.ts";
const half = strokeWidth / 2;
const outer = offsetPolygons([points], half);
const inner = offsetPolygons([points], -half);
const ringContours = [...outer, ...inner].map((c) => c.map(([x, y]) => [x, -y] as [number, number]));

console.log("outer", outer.length, "inner", inner.length);
console.log("ring minDim", polygonMinDimension(ringContours[0]));

const segments = generateHatch(ringContours, boundingBox(ringContours), {
  linePitch: params.rowStep,
  margin: 0,
  evenOddCompound: true,
});
console.log("evenOdd segments", segments.length);

const segmentsSingle = generateHatch([ringContours[0]], boundingBox([ringContours[0]]), {
  linePitch: params.rowStep,
  margin: 0,
});
console.log("outer-only segments", segmentsSingle.length);

// Check circle element path (filled approximation)
const filled = [];
for (let i = 0; i < steps; i += 1) {
  const angle = (i / steps) * Math.PI * 2;
  filled.push([cx + Math.cos(angle) * r, cy + Math.sin(angle) * r]);
}
const filledPlot = filled.map(([x, y]) => [x, -y] as [number, number]);
console.log(
  "filled circle segments",
  generateHatch([filledPlot], boundingBox([filledPlot]), { linePitch: params.rowStep, margin: 0 }).length,
);

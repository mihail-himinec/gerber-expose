import { offsetPolygons } from "../src/lib/cam/clipperGeom.ts";
import { generateHatch, scanLineIntervals } from "../src/lib/cam/hatch.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { boundingBox } from "../src/lib/cam/extractGeometry.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";

const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.45), "in");
const params = buildExposureCamParams(pitch, mmToSourceUnits(0.1, "in"));

// Match sample GTO dot: r=0.018, stroke=0.01
const r = 0.018;
const cx = 0.422;
const cy = -0.404;
const half = 0.005;
const steps = 32;
const pts: [number, number][] = [];
for (let i = 0; i <= steps; i += 1) {
  const a = (i / steps) * Math.PI * 2;
  pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
}

const outer = offsetPolygons([pts], half);
const inner = offsetPolygons([pts], -half);
const ring = [...outer, ...inner].map((c) => c.map(([x, y]) => [x, -y] as [number, number]));
const bb = boundingBox(ring);

console.log({ pitch: params.rowStep, bb, outer: outer.length, inner: inner.length });

for (const yOff of [-0.004, -0.002, 0, 0.002, 0.004]) {
  const y = -cy + yOff; // plot y
  const intervals = scanLineIntervals(ring, y, true, false);
  console.log("y", y.toFixed(4), "evenOdd intervals", intervals.length, intervals.slice(0, 3));
}

const segs = generateHatch(ring, bb, {
  linePitch: params.rowStep,
  margin: 0,
  evenOddCompound: true,
});
console.log("evenOdd segments", segs.length);

const segsOuter = generateHatch([ring[0]], bb, { linePitch: params.rowStep, margin: 0 });
console.log("outer-only segments", segsOuter.length);

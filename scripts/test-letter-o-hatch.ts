import { generateHatch, scanLineIntervals } from "../src/lib/cam/hatch.ts";

// Simulate letter O: outer + inner stroke buffers as two separate contours (same Gerber graphic).
function annulus(cx: number, cy: number, rOuter: number, rInner: number, steps = 64): Point[][] {
  const outer: Point[] = [];
  const inner: Point[] = [];
  for (let i = 0; i < steps; i += 1) {
    const a = (i / steps) * Math.PI * 2;
    outer.push([cx + Math.cos(a) * rOuter, cy + Math.sin(a) * rOuter]);
    inner.push([cx + Math.cos(a) * rInner, cy + Math.sin(a) * rInner]);
  }
  return [outer, inner.reverse()];
}

type Point = [number, number];

const [outer, inner] = annulus(0, 0, 1.0, 0.85);
const strokeOuter = 0.08;
const strokeInner = 0.08;

function offsetCircle(points: Point[], delta: number): Point[] {
  const cx = points.reduce((s, p) => s + p[0], 0) / points.length;
  const cy = points.reduce((s, p) => s + p[1], 0) / points.length;
  return points.map(([x, y]) => {
    const len = Math.hypot(x - cx, y - cy) || 1;
    return [(x - cx) * (1 + delta / len) + cx, (y - cy) * (1 + delta / len) + cy] as Point;
  });
}

const outerRing = offsetCircle(outer, strokeOuter);
const outerHole = offsetCircle(outer, -strokeOuter);
const innerRingOuter = offsetCircle(inner, strokeInner);
const innerRingInner = offsetCircle(inner, -strokeInner);

// Two separate stroke footprints (outer stroke + inner stroke of the O).
const outerStrokePoly = [...outerRing, ...outerHole.slice().reverse()];
const innerStrokePoly = [...innerRingOuter, ...innerRingInner.slice().reverse()];

const yMid = 0;
const separate = scanLineIntervals([outerStrokePoly], yMid).length
  + scanLineIntervals([innerStrokePoly], yMid).length;
const compound = scanLineIntervals([outerStrokePoly, innerStrokePoly], yMid);

const bbox = { minX: -1.2, minY: -1.2, maxX: 1.2, maxY: 1.2 };
const hatchSeparate =
  generateHatch([outerStrokePoly], bbox, { linePitch: 0.05, margin: 0 }).length +
  generateHatch([innerStrokePoly], bbox, { linePitch: 0.05, margin: 0 }).length;
const hatchCompound = generateHatch([outerStrokePoly, innerStrokePoly], bbox, {
  linePitch: 0.05,
  margin: 0,
}).length;

console.log({
  yMidIntervalsSeparate: separate,
  yMidIntervalsCompound: compound.length,
  hatchLinesSeparate: hatchSeparate,
  hatchLinesCompound: hatchCompound,
});

// Through hole center — should have 0 fill intervals.
const yHole = 0;
const holeIntervals = scanLineIntervals([outerStrokePoly, innerStrokePoly], yHole);
console.log("hole center intervals:", holeIntervals);

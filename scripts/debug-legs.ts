import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { extractExposureElements } from "../src/lib/cam/exposureElements.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { generateTraceFill, junctionToleranceFromPitch } from "../src/lib/cam/traceFill.ts";
import { buildAnalyticLegOffsetChains } from "../src/lib/cam/traceOffsetLegs.ts";
import { buildCenterlineOffsetPass } from "../src/lib/cam/traceCenterlineOffset.ts";
import { splitCenterlineAtMacroLegs, isColinearSegment, isChamferVertex } from "../src/lib/cam/traceOffsetCommon.ts";
import { mergeConnectedTraces } from "../src/lib/cam/traceMerge.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";
import type { TraceOffsetStrategy } from "../src/lib/cam/traceOffsetStrategy.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const readResult = await read(
  fs.readdirSync(path.join(__dirname, "../samples")).map((n) => path.join(__dirname, "../samples", n)),
);
const plotResult = plot(readResult);
const top = readResult.layers.find((l) => l.type === "copper" && l.side === "top")!;
const tree = plotResult.plotTreesById[top.id];
const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.3), "in");
const params = buildExposureCamParams(pitch, mmToSourceUnits(0.1, "in"));
const tol = junctionToleranceFromPitch(params.rowStep);
const el = mergeConnectedTraces(
  extractExposureElements(tree, pitch).filter((e) => e.kind === "trace"),
  tol,
)[5];

console.log("trace 5 width", el.width, "pts", el.centerline.length);
el.centerline.forEach((p, i) => console.log(`  ${i}`, p.map((x) => x.toFixed(4))));

for (let i = 1; i < el.centerline.length - 1; i += 1) {
  const prev = el.centerline[i - 1];
  const v = el.centerline[i];
  const next = el.centerline[i + 1];
  const inDx = v[0] - prev[0];
  const inDy = v[1] - prev[1];
  const outDx = next[0] - v[0];
  const outDy = next[1] - v[1];
  const dot =
    (inDx * outDx + inDy * outDy) /
    (Math.hypot(inDx, inDy) * Math.hypot(outDx, outDy));
  const angleDeg = (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
  console.log(`  vertex ${i} angle=${angleDeg.toFixed(1)} chamfer=${isChamferVertex(prev, v, next)}`);
}

const segs = splitCenterlineAtMacroLegs(el.centerline, Math.max(el.width * 3, 0.01));
console.log(
  "segments",
  segs.length,
  segs.map((s, i) => ({ i, len: s.length, colinear: isColinearSegment(s) })),
);

const halfInset = Math.max(el.width / 2 - params.spotRadius, params.rowStep * 0.05);
const arcStep = Math.min(params.rowStep * 0.35, params.spotRadius * 0.45);
const offset = -halfInset;

const walk = buildCenterlineOffsetPass(el.centerline, offset, arcStep, false);
console.log("walk pass pts", walk.length);

const legs = buildAnalyticLegOffsetChains({
  centerline: el.centerline,
  width: el.width,
  offset,
  arcStep,
});
console.log(
  "legs raw chains",
  legs.length,
  legs.map((c, i) => ({ i, pts: c.points.length, start: c.points[0], end: c.points[c.points.length - 1] })),
);

for (const strat of ["analytic-walk", "analytic-legs", "clipper-seam"] as TraceOffsetStrategy[]) {
  const fill = generateTraceFill(el.centerline, el.width, params, el.closed, {
    traceOffsetStrategy: strat,
  });
  const probe: [number, number] = [3.106, 2.648];
  let minD = Infinity;
  for (const c of fill) {
    for (const pt of c.points) {
      minD = Math.min(minD, Math.hypot(pt[0] - probe[0], pt[1] - probe[1]));
    }
  }
  console.log(strat, "chains", fill.length, "probe gap", minD.toFixed(4));
}

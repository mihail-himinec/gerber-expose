import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { EndType } from "clipper2-ts";
import { read, plot } from "@tracespace/core";

import { extractExposureElements } from "../src/lib/cam/exposureElements.ts";
import { offsetCenterlinePass } from "../src/lib/cam/clipperGeom.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { generateTraceFill } from "../src/lib/cam/traceFill.ts";
import { mergeConnectedTraces } from "../src/lib/cam/traceMerge.ts";
import { junctionToleranceFromPitch } from "../src/lib/cam/traceFill.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";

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

const halfInset = Math.max(el.width / 2 - params.spotRadius, params.rowStep * 0.05);
const delta = -halfInset;

// segments like splitCenterlineAtChamfers
const chamfers = [4, 6];
const segments = [
  el.centerline.slice(0, chamfers[0] + 1),
  el.centerline.slice(chamfers[0], chamfers[1] + 1),
  el.centerline.slice(chamfers[1]),
];
console.log(
  "segments lengths",
  segments.map((s) => s.length),
);

const filled = generateTraceFill(el.centerline, el.width, params, el.closed);
console.log("chains", filled.length);
const v6 = el.centerline[6];
const near = filled.filter((c) =>
  c.points.some((p) => Math.hypot(p[0] - v6[0], p[1] - v6[1]) < 0.03),
);
console.log("chains near v6", near.length);
for (const chain of near.slice(0, 4)) {
  console.log(
    chain.points
      .filter((p) => Math.hypot(p[0] - v6[0], p[1] - v6[1]) < 0.03)
      .map((p) => p.map((x) => x.toFixed(4))),
  );
}

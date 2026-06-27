import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { extractExposureElements } from "../src/lib/cam/exposureElements.ts";
import { offsetCenterlinePass } from "../src/lib/cam/clipperGeom.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { mergeConnectedTraces } from "../src/lib/cam/traceMerge.ts";
import { junctionToleranceFromPitch } from "../src/lib/cam/traceFill.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const readResult = await read(fs.readdirSync(samplesDir).map((n) => path.join(samplesDir, n)));
const plotResult = plot(readResult);
const top = readResult.layers.find((l) => l.type === "copper" && l.side === "top")!;
const tree = plotResult.plotTreesById[top.id];

const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.3), "in");
const params = buildExposureCamParams(pitch, mmToSourceUnits(0.1, "in"));
const tol = junctionToleranceFromPitch(params.rowStep);
const traces = mergeConnectedTraces(
  extractExposureElements(tree, pitch).filter((e) => e.kind === "trace"),
  tol,
);
const el = traces[5];
const halfInset = Math.max(el.width / 2 - params.spotRadius, params.rowStep * 0.05);
const delta = -halfInset;
const pass = offsetCenterlinePass(el.centerline, delta, false);

console.log(`outer pass delta=${delta.toFixed(4)} pts=${pass.length}`);
const nearY = pass.filter(([x, y]) => Math.abs(y - 2.647) < 0.004);
console.log("points near y=2.647:", nearY.map(([x, y]) => [x.toFixed(4), y.toFixed(4)]));

const nearV4 = pass.filter(([x, y]) => Math.hypot(x - 2.65, y - 2.67) < 0.05);
console.log("near v4:", nearV4.slice(0, 6).map(([x, y]) => [x.toFixed(4), y.toFixed(4)]));

const nearV6 = pass.filter(([x, y]) => Math.hypot(x - 3.1, y - 2.67) < 0.05);
console.log("near v6:", nearV6.slice(0, 8).map(([x, y]) => [x.toFixed(4), y.toFixed(4)]));

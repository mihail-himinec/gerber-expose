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
console.log("centerline:");
el.centerline.forEach((p, i) => console.log(`  ${i}`, p));

const halfInset = Math.max(el.width / 2 - params.spotRadius, params.rowStep * 0.05);
const offsets = [-halfInset, 0, halfInset];
for (const delta of offsets) {
  const p = offsetCenterlinePass(el.centerline, delta, false);
  console.log(`\noffset ${delta.toFixed(4)} start`, p[0]?.map((x) => x.toFixed(4)), "end", p[p.length - 1]?.map((x) => x.toFixed(4)));
  const v6 = el.centerline[6];
  const ds = Math.hypot(p[0][0] - v6[0], p[0][1] - v6[1]);
  const de = Math.hypot(p[p.length - 1][0] - v6[0], p[p.length - 1][1] - v6[1]);
  const gap = Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]);
  console.log(`  near v6: start=${ds.toFixed(4)} end=${de.toFixed(4)} endpointGap=${gap.toFixed(4)}`);
}

const pass = offsetCenterlinePass(el.centerline, -halfInset, false);

for (const vi of [4, 6]) {
  const v = el.centerline[vi];
  console.log(`\n=== vertex ${vi} ${v} ===`);
  for (let i = 1; i < pass.length; i += 1) {
    const d = Math.hypot(pass[i][0] - pass[i - 1][0], pass[i][1] - pass[i - 1][1]);
    const mid: [number, number] = [
      (pass[i][0] + pass[i - 1][0]) / 2,
      (pass[i][1] + pass[i - 1][1]) / 2,
    ];
    const near = Math.hypot(mid[0] - v[0], mid[1] - v[1]) < 0.02;
    if (near && d > 0.004) {
      console.log(
        `jump i=${i} d=${d.toFixed(4)}`,
        pass[i - 1].map((x) => x.toFixed(4)),
        "->",
        pass[i].map((x) => x.toFixed(4)),
      );
    }
  }
  for (let i = 0; i < pass.length; i += 1) {
    if (Math.hypot(pass[i][0] - v[0], pass[i][1] - v[1]) < 0.025) {
      console.log(`pass[${i}]`, pass[i].map((x) => x.toFixed(4)));
    }
  }
}

console.log("\n=== consecutive jumps near v6 ===");
const v6 = el.centerline[6];
for (let i = 1; i < pass.length; i += 1) {
  const d = Math.hypot(pass[i][0] - pass[i - 1][0], pass[i][1] - pass[i - 1][1]);
  const near =
    Math.hypot(pass[i][0] - v6[0], pass[i][1] - v6[1]) < 0.03 ||
    Math.hypot(pass[i - 1][0] - v6[0], pass[i - 1][1] - v6[1]) < 0.03;
  if (near) {
    console.log(
      `pass[${i - 1}]->[${i}] d=${d.toFixed(4)}`,
      pass[i - 1].map((x) => x.toFixed(4)),
      "->",
      pass[i].map((x) => x.toFixed(4)),
    );
  }
}

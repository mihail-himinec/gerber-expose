import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { extractExposureElements } from "../src/lib/cam/exposureElements.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { buildTraceJunctionInfo, junctionToleranceFromPitch } from "../src/lib/cam/traceFill.ts";
import { mergeConnectedTraces } from "../src/lib/cam/traceMerge.ts";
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
const raw = extractExposureElements(tree, pitch);
const traces = raw.filter((e) => e.kind === "trace");
const merged = mergeConnectedTraces(traces, tol);
const oldJ = buildTraceJunctionInfo(raw, tol);
const newJ = buildTraceJunctionInfo(
  [...merged, ...raw.filter((e) => e.kind !== "trace")],
  tol,
);

console.log({
  tracesBefore: traces.length,
  tracesAfter: merged.length,
  junctionsBefore: oldJ.size,
  junctionsAfter: newJ.size,
});

for (const j of newJ.values()) {
  console.log(" junction", j.point.map((v) => v.toFixed(4)), "w", j.maxWidth.toFixed(4));
}

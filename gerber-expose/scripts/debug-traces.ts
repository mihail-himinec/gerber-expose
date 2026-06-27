import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { buildExposureFill } from "../src/lib/cam/exposureFill.ts";
import { extractExposureElements } from "../src/lib/cam/exposureElements.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const filePaths = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(filePaths);
const plotResult = plot(readResult);
const top = readResult.layers.find((layer) => layer.type === "copper" && layer.side === "top")!;
const tree = plotResult.plotTreesById[top.id];

const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.3), "in");
const spot = mmToSourceUnits(0.1, "in");
const params = buildExposureCamParams(pitch, spot);

const elements = extractExposureElements(tree, pitch);
const fill = buildExposureFill(tree, params);

const traceElements = elements.filter((e) => e.kind === "trace");
console.log("traces:", traceElements.length);

for (let ti = 0; ti < traceElements.length; ti += 1) {
  const trace = traceElements[ti];
  let maxSeg = 0;
  let totalLen = 0;
  for (const chain of fill.chains) {
    for (let i = 1; i < chain.points.length; i += 1) {
      const dx = chain.points[i][0] - chain.points[i - 1][0];
      const dy = chain.points[i][1] - chain.points[i - 1][1];
      const len = Math.hypot(dx, dy);
      totalLen += len;
      if (len > maxSeg) maxSeg = len;
    }
  }
}

// Find longest segments per chain
const longSegs: Array<{ chainIdx: number; len: number; a: [number, number]; b: [number, number] }> = [];
fill.chains.forEach((chain, ci) => {
  for (let i = 1; i < chain.points.length; i += 1) {
    const a = chain.points[i - 1];
    const b = chain.points[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > 0.15) {
      longSegs.push({ chainIdx: ci, len, a, b });
    }
  }
});

longSegs.sort((x, y) => y.len - x.len);
console.log("long segments (>0.15in):", longSegs.slice(0, 8));

for (let ti = 0; ti < traceElements.length; ti += 1) {
  const t = traceElements[ti];
  const cl = t.centerline;
  let len = 0;
  for (let i = 1; i < cl.length; i += 1) {
    len += Math.hypot(cl[i][0] - cl[i - 1][0], cl[i][1] - cl[i - 1][1]);
  }
  console.log(`trace ${ti}: width=${t.width.toFixed(4)} len=${len.toFixed(4)} pts=${cl.length} closed=${t.closed}`);
  console.log(`  start=${cl[0]} end=${cl[cl.length - 1]}`);
}

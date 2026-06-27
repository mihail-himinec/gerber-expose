import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";
import { IMAGE_PATH, LINE } from "@tracespace/plotter";

import { extractExposureElements } from "../src/lib/cam/exposureElements.ts";
import { generateTraceFill } from "../src/lib/cam/traceFill.ts";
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
const params = buildExposureCamParams(pitch, mmToSourceUnits(0.1, "in"));
const elements = extractExposureElements(tree, pitch);

// Y void triangle between arms
const inVoid = (x: number, y: number) => x >= 2.35 && x <= 2.75 && y >= 2.72 && y <= 2.94;

console.log("=== Trace elements in void box ===");
for (const [index, element] of elements.entries()) {
  if (element.kind !== "trace") {
    continue;
  }
  const chains = generateTraceFill(element.centerline, element.width, params, element.closed);
  for (const chain of chains) {
    for (let i = 1; i < chain.points.length; i += 1) {
      const a = chain.points[i - 1];
      const b = chain.points[i];
      const mx = (a[0] + b[0]) / 2;
      const my = (a[1] + b[1]) / 2;
      if (inVoid(mx, my)) {
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        console.log({ index, len: len.toFixed(4), a, b, width: element.width });
      }
    }
  }
}

console.log("\n=== Raw Gerber segments in void box ===");
function walk(g: { type: string; width?: number; segments?: Array<{ type: string; start: [number, number]; end: [number, number] }>; children?: unknown[] }): void {
  if (g.type === IMAGE_PATH && g.segments) {
    for (const segment of g.segments) {
      if (segment.type !== LINE) {
        continue;
      }
      const mx = (segment.start[0] + segment.end[0]) / 2;
      const my = (segment.start[1] + segment.end[1]) / 2;
      if (inVoid(mx, my)) {
        console.log("raw", [segment.start[0], segment.start[1]], "->", [segment.end[0], segment.end[1]], "w", g.width);
      }
    }
  }
  g.children?.forEach((child) => walk(child as Parameters<typeof walk>[0]));
}
tree.children.forEach((child) => walk(child as Parameters<typeof walk>[0]));

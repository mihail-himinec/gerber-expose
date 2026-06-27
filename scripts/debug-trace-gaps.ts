import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";
import { IMAGE_PATH, LINE } from "@tracespace/plotter";

import { extractExposureElements } from "../src/lib/cam/exposureElements.ts";
import { pathSubchainsFromSegments } from "../src/lib/cam/extractGeometry.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const filePaths = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(filePaths);
const plotResult = plot(readResult);
const top = readResult.layers.find((layer) => layer.type === "copper" && layer.side === "top")!;
const tree = plotResult.plotTreesById[top.id];
const elements = extractExposureElements(tree, 0.002);

function dist(a: [number, number], b: [number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

console.log("=== TRACE CONNECTIVITY ===");
elements
  .filter((element) => element.kind === "trace")
  .forEach((trace, index) => {
    let maxGap = 0;
    let gapAt = -1;
    for (let i = 1; i < trace.centerline.length; i += 1) {
      const d = dist(trace.centerline[i - 1], trace.centerline[i]);
      if (d > maxGap) {
        maxGap = d;
        gapAt = i;
      }
    }
    const len = trace.centerline
      .slice(1)
      .reduce((sum, point, i) => sum + dist(point, trace.centerline[i]), 0);
    console.log({
      index,
      width: trace.width,
      pts: trace.centerline.length,
      len: len.toFixed(4),
      maxGap: maxGap.toFixed(4),
      gapAt,
      start: trace.centerline[0],
      end: trace.centerline.at(-1),
    });
  });

console.log("\n=== IMAGE_PATH segment gaps (within same graphic) ===");
let pathIndex = 0;
function walk(graphic: {
  type: string;
  width?: number;
  segments?: Array<{ type: string; start: [number, number]; end: [number, number] }>;
  children?: unknown[];
}): void {
  if (graphic.type === IMAGE_PATH && graphic.segments) {
    let prevEnd: [number, number] | null = null;
    graphic.segments.forEach((segment, segmentIndex) => {
      if (segment.type !== LINE) {
        return;
      }
      const start: [number, number] = [segment.start[0], segment.start[1]];
      const end: [number, number] = [segment.end[0], segment.end[1]];
      if (prevEnd) {
        const gap = dist(prevEnd, start);
        if (gap > 0.001) {
          console.log({
            pathIndex,
            segmentIndex,
            gap: gap.toFixed(4),
            prevEnd,
            start,
            width: graphic.width,
          });
        }
      }
      prevEnd = end;
    });
    const subchains = pathSubchainsFromSegments(graphic.segments);
    if (subchains.length > 1) {
      console.log({ pathIndex, subchains: subchains.length, width: graphic.width });
    }
    pathIndex += 1;
  }
  graphic.children?.forEach((child) => walk(child as Parameters<typeof walk>[0]));
}
tree.children.forEach((child) => walk(child as Parameters<typeof walk>[0]));

// Area from screenshot: roughly y=2.85-3.15, x=1.5-3.0 (plot coords, Y-up)
console.log("\n=== Traces in screenshot area ===");
for (const [index, element] of elements.entries()) {
  if (element.kind !== "trace") {
    continue;
  }
  const inArea = element.centerline.some(
    ([x, y]) => x >= 1.4 && x <= 3.1 && y >= 2.7 && y <= 3.2,
  );
  if (inArea) {
    console.log("trace", index, "w", element.width, "pts", element.centerline.length);
    element.centerline.forEach((point, pointIndex) => {
      console.log(" ", pointIndex, point);
    });
  }
}

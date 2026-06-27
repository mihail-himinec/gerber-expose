import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";
import { IMAGE_PATH } from "@tracespace/plotter";

import { extractExposureElements } from "../src/lib/cam/exposureElements.ts";
import { generateTraceFill } from "../src/lib/cam/traceFill.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { pathSubchainsFromSegments } from "../src/lib/cam/extractGeometry.ts";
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

console.log(
  "counts",
  elements.reduce<Record<string, number>>((acc, element) => {
    acc[element.kind] = (acc[element.kind] ?? 0) + 1;
    return acc;
  }, {}),
);

let pathIndex = 0;
function walkGraphic(graphic: {
  type: string;
  segments?: Parameters<typeof pathSubchainsFromSegments>[0];
  children?: unknown[];
}): void {
  if (graphic.type === IMAGE_PATH && graphic.segments) {
    if (pathIndex === 3) {
      console.log("PATH 3 segments:");
      graphic.segments.forEach((segment, index) => {
        console.log(index, segment.type, [segment.start[0], segment.start[1]], "->", [
          segment.end[0],
          segment.end[1],
        ]);
      });
      const subchains = pathSubchainsFromSegments(graphic.segments);
      console.log("subchains", subchains.length);
      subchains.forEach((subchain, subIndex) => {
        console.log(" sub", subIndex, "pts", subchain.length, "start", subchain[0], "end", subchain.at(-1));
        for (let j = 1; j < subchain.length; j += 1) {
          const d = Math.hypot(subchain[j][0] - subchain[j - 1][0], subchain[j][1] - subchain[j - 1][1]);
          if (d > 0.15) {
            console.log("  JUMP", j, d.toFixed(4), subchain[j - 1], subchain[j]);
          }
        }
      });
    }
    pathIndex += 1;
  }
  if (Array.isArray(graphic.children)) {
    for (const child of graphic.children) {
      walkGraphic(child as Parameters<typeof walkGraphic>[0]);
    }
  }
}
tree.children.forEach((child) => walkGraphic(child as Parameters<typeof walkGraphic>[0]));

const rawSegs: Array<{ a: [number, number]; b: [number, number]; hw: number }> = [];
function collectPaths(graphic: {
  type: string;
  width?: number;
  segments?: Array<{ type: string; start: [number, number]; end: [number, number] }>;
  children?: unknown[];
}): void {
  if (graphic.type === IMAGE_PATH && graphic.segments) {
    const hw = Math.max(graphic.width ?? 0.01, 0.01) / 2;
    for (const segment of graphic.segments) {
      if (segment.type === "line") {
        rawSegs.push({ a: [segment.start[0], segment.start[1]], b: [segment.end[0], segment.end[1]], hw });
      }
    }
  }
  graphic.children?.forEach((child) => collectPaths(child as Parameters<typeof collectPaths>[0]));
}
tree.children.forEach((child) => collectPaths(child as Parameters<typeof collectPaths>[0]));

function distSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-12) {
    return Math.hypot(px - ax, py - ay);
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function nearTrace(x: number, y: number, halfWidth: number): boolean {
  for (const segment of rawSegs) {
    if (distSeg(x, y, segment.a[0], segment.a[1], segment.b[0], segment.b[1]) <= segment.hw + 0.001) {
      return true;
    }
  }
  return false;
}

let bad = 0;
let badLong = 0;
for (const element of elements.filter((item) => item.kind === "trace")) {
  const chains = generateTraceFill(element.centerline, element.width, params, element.closed);
  for (const chain of chains) {
    for (let i = 1; i < chain.points.length; i += 1) {
      const a = chain.points[i - 1];
      const b = chain.points[i];
      const mx = (a[0] + b[0]) / 2;
      const my = (a[1] + b[1]) / 2;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!nearTrace(mx, my, element.width / 2)) {
        bad += 1;
        if (len > 0.08) {
          badLong += 1;
          console.log("TRACE BAD", len.toFixed(4), a, b, "w", element.width);
        }
      }
    }
  }
}
console.log({ traceBad: bad, traceBadLong: badLong });

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";
import { ARC, IMAGE_PATH, LINE, type PathSegment } from "@tracespace/plotter";

import { buildExposureFill } from "../src/lib/cam/exposureFill.ts";
import { extractExposureElements } from "../src/lib/cam/exposureElements.ts";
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
const spot = mmToSourceUnits(0.1, "in");
const params = buildExposureCamParams(pitch, spot);
const elements = extractExposureElements(tree, pitch);
const fill = buildExposureFill(tree, params);

interface RawSeg {
  start: [number, number];
  end: [number, number];
  halfWidth: number;
}

const rawSegs: RawSeg[] = [];

function collectRawSegs(segments: PathSegment[], halfWidth: number): void {
  for (const segment of segments) {
    if (segment.type === LINE) {
      rawSegs.push({
        start: [segment.start[0], segment.start[1]],
        end: [segment.end[0], segment.end[1]],
        halfWidth,
      });
      continue;
    }

    const arcPts: [number, number][] = [];
    const [_, __, startAngle] = segment.start;
    const [ex, ey, endAngle] = segment.end;
    const [cx, cy] = segment.center;
    const radius = segment.radius;
    let delta = endAngle - startAngle;
    if (delta <= 0) {
      delta += Math.PI * 2;
    }
    const steps = Math.max(6, Math.ceil((delta / (Math.PI * 2)) * 24));
    let px = segment.start[0];
    let py = segment.start[1];
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const angle = startAngle + delta * t;
      const nx = cx + Math.cos(angle) * radius;
      const ny = cy + Math.sin(angle) * radius;
      rawSegs.push({ start: [px, py], end: [nx, ny], halfWidth });
      px = nx;
      py = ny;
    }
    rawSegs.push({ start: [px, py], end: [ex, ey], halfWidth });
  }
}

function walkGraphic(graphic: { type: string; segments?: PathSegment[]; width?: number; children?: unknown[]; shape?: unknown }): void {
  if (graphic.type === IMAGE_PATH && graphic.segments) {
    collectRawSegs(graphic.segments, Math.max(graphic.width ?? 0.01, 0.01) / 2);
  }
  if (Array.isArray(graphic.children)) {
    for (const child of graphic.children) {
      walkGraphic(child as typeof graphic);
    }
  }
}

for (const child of tree.children) {
  walkGraphic(child as Parameters<typeof walkGraphic>[0]);
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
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

function nearRawCopper(x: number, y: number): boolean {
  for (const s of rawSegs) {
    if (distToSegment(x, y, s.start[0], s.start[1], s.end[0], s.end[1]) <= s.halfWidth + 0.0008) {
      return true;
    }
  }
  return false;
}

let bad = 0;
let badLong = 0;
for (const chain of fill.chains) {
  for (let i = 1; i < chain.points.length; i += 1) {
    const a = chain.points[i - 1];
    const b = chain.points[i];
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!nearRawCopper(mx, my)) {
      bad += 1;
      if (len > 0.05) {
        badLong += 1;
      }
      if (bad <= 12) {
        console.log("BAD seg", len.toFixed(4), a, "->", b);
      }
    }
  }
}

console.log({
  bad,
  badLong,
  totalSegs: fill.chains.reduce((s, c) => s + Math.max(0, c.points.length - 1), 0),
  rawSegs: rawSegs.length,
});

console.log("\n=== Trace centerline jumps ===");
elements
  .filter((element) => element.kind === "trace")
  .forEach((trace, index) => {
    let maxJump = 0;
    let maxAt = -1;
    for (let j = 1; j < trace.centerline.length; j += 1) {
      const d = Math.hypot(
        trace.centerline[j][0] - trace.centerline[j - 1][0],
        trace.centerline[j][1] - trace.centerline[j - 1][1],
      );
      if (d > maxJump) {
        maxJump = d;
        maxAt = j;
      }
    }
    if (maxJump > 0.06) {
      console.log({
        index,
        maxJump: maxJump.toFixed(4),
        maxAt,
        pts: trace.centerline.length,
        width: trace.width,
        start: trace.centerline[0],
        end: trace.centerline[trace.centerline.length - 1],
      });
    }
  });

console.log("\n=== IMAGE_PATH subchain counts (pen-up splits) ===");
let pathIndex = 0;
function walkPaths(graphic: { type: string; segments?: PathSegment[]; width?: number; children?: unknown[] }): void {
  if (graphic.type === IMAGE_PATH && graphic.segments) {
    const subchains = pathSubchainsFromSegments(graphic.segments);
    if (subchains.length > 1) {
      console.log({
        pathIndex,
        subchains: subchains.length,
        segments: graphic.segments.length,
        width: graphic.width,
        lengths: subchains.map((chain) =>
          chain
            .slice(1)
            .reduce((sum, pt, i) => sum + Math.hypot(pt[0] - chain[i][0], pt[1] - chain[i][1]), 0)
            .toFixed(3),
        ),
      });
    }
    pathIndex += 1;
  }
  if (Array.isArray(graphic.children)) {
    for (const child of graphic.children) {
      walkPaths(child as Parameters<typeof walkPaths>[0]);
    }
  }
}
for (const child of tree.children) {
  walkPaths(child as Parameters<typeof walkPaths>[0]);
}

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { extractExposureElements } from "../src/lib/cam/exposureElements.ts";
import { bufferOpenPolyline, offsetCenterlinePass } from "../src/lib/cam/clipperGeom.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { clipChainsToPolygon, pointInsidePolygon } from "../src/lib/cam/polygonTopology.ts";
import { generateTraceFill } from "../src/lib/cam/traceFill.ts";
import { mergeConnectedTraces } from "../src/lib/cam/traceMerge.ts";
import { junctionToleranceFromPitch } from "../src/lib/cam/traceFill.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";
import { offsetPolygons, polygonArea } from "../src/lib/cam/clipperGeom.ts";

type Point = [number, number];

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const readResult = await read(fs.readdirSync(samplesDir).map((n) => path.join(samplesDir, n)));
const plotResult = plot(readResult);
const top = readResult.layers.find((l) => l.type === "copper" && l.side === "top")!;
const tree = plotResult.plotTreesById[top.id];

const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.3), "in");
const spot = mmToSourceUnits(0.1, "in");
const params = buildExposureCamParams(pitch, spot);
const tol = junctionToleranceFromPitch(params.rowStep);
const raw = extractExposureElements(tree, pitch);
const traces = mergeConnectedTraces(
  raw.filter((e) => e.kind === "trace"),
  tol,
);

function distToChains(p: Point, chains: { points: Point[] }[]): number {
  let best = Infinity;
  for (const chain of chains) {
    for (let i = 1; i < chain.points.length; i += 1) {
      const [x1, y1] = chain.points[i - 1];
      const [x2, y2] = chain.points[i];
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - x1) * dx + (p[1] - y1) * dy) / len2)) : 0;
      best = Math.min(best, Math.hypot(p[0] - (x1 + t * dx), p[1] - (y1 + t * dy)));
    }
  }
  return best;
}

function scanBends(traceIdx: number) {
  const el = traces[traceIdx];
  console.log(`\n=== trace ${traceIdx} w=${el.width} pts=${el.centerline.length} ===`);
  el.centerline.forEach((p, i) => console.log(`  ${i}`, p));

  const corridor = bufferOpenPolyline(el.centerline, el.width / 2)[0]!;
  const chains = generateTraceFill(el.centerline, el.width, params, el.closed);
  const spotR = params.spotRadius;

  for (let vi = 1; vi < el.centerline.length - 1; vi += 1) {
    const v = el.centerline[vi];
    const prev = el.centerline[vi - 1];
    const next = el.centerline[vi + 1];
    const ax = v[0] - prev[0];
    const ay = v[1] - prev[1];
    const bx = next[0] - v[0];
    const by = next[1] - v[1];
    const cross = ax * by - ay * bx;

    let maxGap = 0;
    let worst: Point | null = null;
    for (let dx = -0.03; dx <= 0.03; dx += 0.002) {
      for (let dy = -0.03; dy <= 0.03; dy += 0.002) {
        const p: Point = [v[0] + dx, v[1] + dy];
        if (!pointInsidePolygon(p, corridor)) continue;
        const d = distToChains(p, chains);
        if (d > maxGap) {
          maxGap = d;
          worst = p;
        }
      }
    }
    console.log(
      `  vertex ${vi} cross=${cross.toFixed(5)} maxGap=${maxGap.toFixed(5)} worst=${worst?.map((x) => x.toFixed(4))} spotR=${spotR.toFixed(5)}`,
    );
  }
}

// Find traces in screenshot area (horizontal at y~2.67-2.97 with bends)
for (let i = 0; i < traces.length; i += 1) {
  const cl = traces[i].centerline;
  const inArea = cl.some(([x, y]) => x >= 1.5 && x <= 3.3 && y >= 2.6 && y <= 3.2);
  if (inArea && traces[i].width >= 0.04) {
    scanBends(i);
  }
}

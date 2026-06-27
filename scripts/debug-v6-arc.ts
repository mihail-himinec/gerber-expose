import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { extractExposureElements } from "../src/lib/cam/exposureElements.ts";
import { bufferOpenPolyline, offsetPolygons, polygonArea } from "../src/lib/cam/clipperGeom.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { clipChainsToPolygon, pointInsidePolygon } from "../src/lib/cam/polygonTopology.ts";
import { generateTraceFill } from "../src/lib/cam/traceFill.ts";
import { mergeConnectedTraces } from "../src/lib/cam/traceMerge.ts";
import { junctionToleranceFromPitch } from "../src/lib/cam/traceFill.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";

type Point = [number, number];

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

const corridor = bufferOpenPolyline(el.centerline, el.width / 2)[0]!;
const clipMargin = Math.max(params.spotRadius * 0.4, params.rowStep * 0.12);
const clipPoly = offsetPolygons([corridor], clipMargin).reduce((b, c) =>
  polygonArea(c) > polygonArea(b) ? c : b,
);

const filled = generateTraceFill(el.centerline, el.width, params, el.closed);
const probe: Point = [3.106, 2.648];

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

console.log({
  probe,
  inCorridor: pointInsidePolygon(probe, corridor),
  inClip: pointInsidePolygon(probe, clipPoly),
  distFilled: distToChains(probe, filled),
});

const shortChains = filled.filter((c) => c.points.length <= 8);
console.log("short chains (likely corner arcs):", shortChains.length);
for (const chain of shortChains) {
  const mid = chain.points[Math.floor(chain.points.length / 2)];
  if (Math.hypot(mid[0] - 3.1, mid[1] - 2.67) < 0.06) {
    console.log(
      " arc near v6",
      chain.points.map(([x, y]) => [x.toFixed(4), y.toFixed(4)]),
    );
  }
}

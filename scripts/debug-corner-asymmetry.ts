import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { extractExposureElements } from "../src/lib/cam/exposureElements.ts";
import {
  bufferOpenPolyline,
  offsetCenterlinePass,
  toPath64,
} from "../src/lib/cam/clipperGeom.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import {
  buildTraceJunctionInfo,
  generateTraceFill,
  junctionToleranceFromPitch,
} from "../src/lib/cam/traceFill.ts";
import { clipChainsToPolygon, pointInsidePolygon } from "../src/lib/cam/polygonTopology.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";
import { ClipperOffset, EndType, JoinType } from "clipper2-ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const readResult = await read(fs.readdirSync(samplesDir).map((n) => path.join(samplesDir, n)));
const plotResult = plot(readResult);
const top = readResult.layers.find((l) => l.type === "copper" && l.side === "top")!;
const tree = plotResult.plotTreesById[top.id];

const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.3), "in");
const spot = mmToSourceUnits(0.1, "in");
const params = buildExposureCamParams(pitch, spot);
const elements = extractExposureElements(tree, pitch);
const junctionTol = junctionToleranceFromPitch(params.rowStep);
const junctionKeys = new Set(buildTraceJunctionInfo(elements, junctionTol).keys());

function offsetCandidates(centerline: Point[], delta: number): Point[][] {
  const path = toPath64(centerline);
  const co = new ClipperOffset(2, Math.max(1, Math.round(Math.abs(delta) * 10000 * 0.04)));
  co.addPath(path, JoinType.Round, EndType.Round);
  const solution: { x: number; y: number }[][] = [];
  co.execute(Math.round(delta * 10000), solution);
  return solution
    .filter((p) => p.length >= 2)
    .map((p) => p.map(({ x, y }) => [x / 10000, y / 10000] as Point));
}

type Point = [number, number];

function distToNearestChain(p: Point, chains: { points: Point[] }[]): number {
  let best = Infinity;
  for (const chain of chains) {
    for (let i = 1; i < chain.points.length; i += 1) {
      const [x1, y1] = chain.points[i - 1];
      const [x2, y2] = chain.points[i];
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - x1) * dx + (p[1] - y1) * dy) / len2)) : 0;
      const px = x1 + t * dx;
      const py = y1 + t * dy;
      best = Math.min(best, Math.hypot(p[0] - px, p[1] - py));
    }
  }
  return best;
}

for (const idx of [5, 8]) {
  const el = elements[idx];
  if (el.kind !== "trace") continue;

  console.log(`\n=== trace ${idx} w=${el.width} ===`);
  el.centerline.forEach((p, i) => console.log(`  ${i}`, p));

  const halfInset = Math.max(el.width / 2 - params.spotRadius, params.rowStep * 0.05);
  const offsets = [-halfInset, -halfInset / 2, 0, halfInset / 2, halfInset];

  for (const delta of offsets) {
    const cands = offsetCandidates(el.centerline, delta);
    const picked = offsetCenterlinePass(el.centerline, delta, false);
    console.log(`  delta=${delta.toFixed(5)} candidates=${cands.length} pickedPts=${picked.length}`);
    if (cands.length > 1) {
      cands.forEach((c, ci) => {
        const mid = c[Math.floor(c.length / 2)];
        console.log(`    cand${ci} len=${c.length} mid=[${mid.map((v) => v.toFixed(4))}]`);
      });
    }
  }

  const chains = generateTraceFill(el.centerline, el.width, params, el.closed, {
    junctionKeys,
    junctionTolerance: junctionTol,
  });

  const loop = el.centerline;
  const corridor = bufferOpenPolyline(loop, el.width / 2)[0]!;

  const corner =
    idx === 5
      ? ([2.58, 2.655] as Point)
      : ([3.17, 2.655] as Point);

  const rawChains = offsets
    .map((offset) => ({
      points: offsetCenterlinePass(el.centerline, offset, false),
    }))
    .filter((c) => c.points.length >= 2);
  const unclippedDist = distToNearestChain(corner, rawChains);

  const inCorridor = pointInsidePolygon(corner, corridor);
  const dist = distToNearestChain(corner, chains);
  console.log(
    `  corner ${corner} inCorridor=${inCorridor} distClipped=${dist.toFixed(5)} distRaw=${unclippedDist.toFixed(5)} spotR=${params.spotRadius.toFixed(5)}`,
  );

  // Grid scan around bend
  const cx = idx === 5 ? 2.625 : 3.125;
  const cy = 2.695;
  let maxGapClipped = 0;
  let maxGapRaw = 0;
  for (let dx = -0.04; dx <= 0.04; dx += 0.005) {
    for (let dy = -0.04; dy <= 0.04; dy += 0.005) {
      const p: Point = [cx + dx, cy + dy];
      if (!pointInsidePolygon(p, corridor)) continue;
      maxGapClipped = Math.max(maxGapClipped, distToNearestChain(p, chains));
      maxGapRaw = Math.max(maxGapRaw, distToNearestChain(p, rawChains));
    }
  }
  console.log(`  maxGapInCorridor clipped=${maxGapClipped.toFixed(5)} raw=${maxGapRaw.toFixed(5)}`);
}

import { buildExposureFill } from "../src/lib/cam/exposureFill.ts";

const fill = buildExposureFill(tree, params);
const allChains = fill.chains;

function scanRegion(label: string, cx: number, cy: number, radius = 0.04) {
  let maxGap = 0;
  let worst: Point | null = null;
  for (let dx = -radius; dx <= radius; dx += 0.003) {
    for (let dy = -radius; dy <= radius; dy += 0.003) {
      const p: Point = [cx + dx, cy + dy];
      const d = distToNearestChain(p, allChains);
      if (d > maxGap) {
        maxGap = d;
        worst = p;
      }
    }
  }
  console.log(`${label} maxGap=${maxGap.toFixed(5)} worst=${worst} spotD=${(params.spotRadius * 2).toFixed(5)}`);
}

function scanRegionInCorridor(
  label: string,
  cx: number,
  cy: number,
  corridor: Point[],
  radius = 0.04,
) {
  let maxGap = 0;
  let worst: Point | null = null;
  for (let dx = -radius; dx <= radius; dx += 0.003) {
    for (let dy = -radius; dy <= radius; dy += 0.003) {
      const p: Point = [cx + dx, cy + dy];
      if (!pointInsidePolygon(p, corridor)) continue;
      const d = distToNearestChain(p, allChains);
      if (d > maxGap) {
        maxGap = d;
        worst = p;
      }
    }
  }
  console.log(
    `${label} inCorridor maxGap=${maxGap.toFixed(5)} worst=${worst} spotD=${(params.spotRadius * 2).toFixed(5)}`,
  );
}

console.log("\n=== Combined fill scan (inside corridor) ===");
for (const idx of [5, 8]) {
  const el = elements[idx];
  if (el.kind !== "trace") continue;
  const corridor = bufferOpenPolyline(el.centerline, el.width / 2)[0]!;
  const cx = idx === 5 ? 2.625 : 3.125;
  scanRegionInCorridor(`trace${idx}Bend`, cx, 2.695, corridor);
  scanRegionInCorridor(`trace${idx}Low`, idx === 5 ? 2.625 : 3.075, 2.67, corridor);
  scanRegionInCorridor(`trace${idx}Top`, idx === 5 ? 2.65 : 3.1, 2.97, corridor);
}

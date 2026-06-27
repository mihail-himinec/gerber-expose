import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { extractExposureElements } from "../src/lib/cam/exposureElements.ts";
import { bufferOpenPolyline, offsetCenterlinePass } from "../src/lib/cam/clipperGeom.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { clipChainsToPolygon, pointInsidePolygon } from "../src/lib/cam/polygonTopology.ts";
import { generateTraceFill } from "../src/lib/cam/traceFill.ts";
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
const params = buildExposureCamParams(pitch, mmToSourceUnits(0.1, "in"));
const elements = extractExposureElements(tree, pitch);

function corridorClipPolygon(corridor: Point[], margin: number): Point[] {
  const inflated = offsetPolygons([corridor], margin);
  if (inflated.length === 0) return corridor;
  return inflated.reduce((best, c) => (polygonArea(c) > polygonArea(best) ? c : best));
}

for (const idx of [5, 8]) {
  const el = elements[idx];
  if (el.kind !== "trace") continue;

  const width = el.width;
  const spotRadius = params.spotRadius;
  const halfInset = Math.max(width / 2 - spotRadius, pitch * 0.05);
  const corridor = bufferOpenPolyline(el.centerline, width / 2)[0]!;
  const clipMargin = Math.max(spotRadius * 0.4, pitch * 0.12);
  const clipPoly = corridorClipPolygon(corridor, clipMargin);

  for (const delta of [-halfInset, halfInset]) {
    const raw = offsetCenterlinePass(el.centerline, delta, false);
    const clipped = clipChainsToPolygon([{ points: raw }], clipPoly)[0]?.points ?? [];

    console.log(`\n=== trace ${idx} pass delta=${delta.toFixed(4)} ===`);
    console.log("raw pts near corner (x between 2.55-3.2, y 2.63-2.75):");
    for (let i = 0; i < raw.length; i += 1) {
      const [x, y] = raw[i];
      if (x >= 2.55 && x <= 3.2 && y >= 2.63 && y <= 2.75) {
        const inClip = i > 0 ? "..." : "";
        console.log(`  [${i}]`, x.toFixed(4), y.toFixed(4));
      }
    }
    const inClipped = new Set(clipped.map((p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`));
    let droppedNearCorner = 0;
    for (let i = 1; i < raw.length; i += 1) {
      const a = raw[i - 1];
      const b = raw[i];
      const mx = (a[0] + b[0]) / 2;
      const my = (a[1] + b[1]) / 2;
      if (mx >= 2.55 && mx <= 3.2 && my >= 2.63 && my <= 2.75) {
        const aIn = inClipped.has(`${a[0].toFixed(6)},${a[1].toFixed(6)}`);
        const bIn = inClipped.has(`${b[0].toFixed(6)},${b[1].toFixed(6)}`);
        if (!aIn && !bIn) droppedNearCorner += 1;
      }
    }
    console.log("droppedSegsNearCorner", droppedNearCorner, "clippedPts", clipped.length, "rawPts", raw.length);
  }
}

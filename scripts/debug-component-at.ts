/**
 * Extract the footprints component near a point from a real sample and run
 * generateIslandConcentric on it with debug — reproduce hollow-pad behavior.
 * Usage: npx tsx scripts/debug-component-at.ts <sample> <x> <y>
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { buildLayerModel } from "../src/lib/layer/index.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { prepareExposureElements } from "../src/lib/cam/exposureFillOffset.ts";
import { buildTraceCorridorContours } from "../src/lib/cam/traceFill.ts";
import { padShapeToPolygon } from "../src/lib/cam/exposureElements.ts";
import { connectedFootprintComponents } from "../src/lib/cam/copperComponents.ts";
import { generateIslandConcentric } from "../src/lib/cam/islandConcentric.ts";
import { junctionToleranceFromPitch } from "../src/lib/cam/traceFill.ts";
import { boundingBox, type Point } from "../src/lib/cam/extractGeometry.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sampleName = process.argv[2] ?? "clockblock";
const px = Number(process.argv[3] ?? "57.0");
const py = Number(process.argv[4] ?? "46.4");

const samplePath = path.join(__dirname, "../samples", sampleName);
const files = fs
  .readdirSync(samplePath)
  .filter((name) => /\.(g[a-z0-9]+|drl|xln|txt)$/i.test(name) && !name.startsWith("."))
  .filter((name) => !/^(how-to|readme)/i.test(name))
  .map((name) => path.join(samplePath, name));

const readResult = await read(files);
const plotResult = plot(readResult);
const layer =
  readResult.layers.find((l) => l.type === "copper" && l.side === "top") ??
  readResult.layers.find((l) => l.type === "copper");
if (!layer) throw new Error("no copper layer");
const parseTree = readResult.parseTreesById[layer.id];
const plotTree = plotResult.plotTreesById[layer.id];

const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.3), "mm");
const params = buildExposureCamParams(pitch, mmToSourceUnits(0.1, "mm"));
const model = buildLayerModel(layer.id, parseTree, plotTree, pitch);

const elements = prepareExposureElements(model.elements, junctionToleranceFromPitch(pitch));
console.log("elements:", elements.length);

const footprints: { data: (typeof elements)[number]; contours: Point[][] }[] = [];
for (const element of elements) {
  if (element.kind !== "trace" && element.kind !== "pad") continue;
  const contours =
    element.kind === "trace"
      ? buildTraceCorridorContours(element.centerline, element.width, element.closed)
      : [padShapeToPolygon(element.shape)].filter((p) => p.length >= 3);
  if (contours.length > 0) footprints.push({ data: element, contours });
}

const components = connectedFootprintComponents(footprints, {
  touchMargin: params.spotRadius * 0.5,
  heal: params.spotRadius,
});
console.log("components:", components.length);

// Find component near the target point
let best: (typeof components)[number] | null = null;
let bestDist = Infinity;
for (const comp of components) {
  const bb = boundingBox(comp.contours);
  const cx = (bb.minX + bb.maxX) / 2;
  const cy = (bb.minY + bb.maxY) / 2;
  const d = Math.hypot(cx - px, cy - py);
  if (d < bestDist) {
    bestDist = d;
    best = comp;
  }
}
if (!best) throw new Error("no component");
console.log(
  "component:",
  best.items.map((it) => (it.kind === "pad" ? `pad(${it.shape.type})` : `trace(w=${it.width.toFixed(3)},n=${it.centerline.length},closed=${it.closed})`)).join(" + "),
  "contours:",
  best.contours.length,
);

const { ringGroups, residual } = generateIslandConcentric(best.contours, {
  pitch: params.rowStep,
  margin: 0,
  spotRadius: params.spotRadius,
  debug: (line) => console.log("  ", line),
});

// Numeric dissection of the first insets — where does the area go?
const { offsetPolygons, orientContoursForInset, polygonArea } = await import(
  "../src/lib/cam/clipperGeom.ts"
);
const trueSigned = (p: Point[]): number => {
  let s = 0;
  for (let i = 0; i < p.length; i += 1) {
    const [x1, y1] = p[i];
    const [x2, y2] = p[(i + 1) % p.length];
    s += x1 * y2 - x2 * y1;
  }
  return s / 2;
};
console.log("component contours (union output):");
best.contours.forEach((p, i) => {
  const b = boundingBox([p]);
  console.log(
    `  c[${i}] n=${p.length} signed=${trueSigned(p).toFixed(4)} bbox=(${b.minX.toFixed(2)},${b.minY.toFixed(2)})-(${b.maxX.toFixed(2)},${b.maxY.toFixed(2)})`,
  );
});
const oriented = orientContoursForInset(best.contours, best.contours.length > 1);
console.log("after orientContoursForInset:");
oriented.forEach((p, i) => {
  const b = boundingBox([p]);
  console.log(
    `  o[${i}] n=${p.length} signed=${trueSigned(p).toFixed(4)} bbox=(${b.minX.toFixed(2)},${b.minY.toFixed(2)})-(${b.maxX.toFixed(2)},${b.maxY.toFixed(2)})`,
  );
});
const signedSum = (paths: Point[][]) => paths.reduce((s, p) => s + polygonArea(p), 0);
console.log(
  `contours=${best.contours.length} signedArea=${signedSum(oriented).toFixed(4)} ` +
    `pos=${oriented.filter((p) => polygonArea(p) > 0).length} neg=${oriented.filter((p) => polygonArea(p) < 0).length}`,
);
const step1 = offsetPolygons(oriented, -params.spotRadius);
console.log(
  `kerf: parts=${step1.length} signedArea=${signedSum(step1).toFixed(4)} ` +
    `pos=${step1.filter((p) => polygonArea(p) > 0).length} neg=${step1.filter((p) => polygonArea(p) < 0).length}`,
);
const step2 = offsetPolygons(step1, -params.rowStep);
console.log(
  `inset1: parts=${step2.length} signedArea=${signedSum(step2).toFixed(4)} ` +
    `pos=${step2.filter((p) => polygonArea(p) > 0).length} neg=${step2.filter((p) => polygonArea(p) < 0).length}`,
);
console.log("step1 (kerf) parts:");
step1.forEach((p, i) => {
  const b = boundingBox([p]);
  console.log(
    `  s1[${i}] n=${p.length} signed=${trueSigned(p).toFixed(4)} bbox=(${b.minX.toFixed(2)},${b.minY.toFixed(2)})-(${b.maxX.toFixed(2)},${b.maxY.toFixed(2)})`,
  );
});
console.log("step2 (inset1) parts:");
step2.forEach((p, i) => {
  const b = boundingBox([p]);
  console.log(
    `  s2[${i}] n=${p.length} signed=${trueSigned(p).toFixed(4)} bbox=(${b.minX.toFixed(2)},${b.minY.toFixed(2)})-(${b.maxX.toFixed(2)},${b.maxY.toFixed(2)})`,
  );
});
const chains = ringGroups.flat();
console.log("chains:", chains.length, "residual:", residual.length);
ringGroups.forEach((grp, gi) => {
  grp.forEach((ch, ci) => {
    const b = boundingBox([ch.points as Point[]]);
    console.log(
      `  grp${gi} chain${ci}: pts=${ch.points.length} bbox=(${b.minX.toFixed(2)},${b.minY.toFixed(2)})-(${b.maxX.toFixed(2)},${b.maxY.toFixed(2)})`,
    );
  });
});

// Coverage sample inside component bbox
const bb = boundingBox(best.contours);
let gaps = 0;
let samples = 0;
const gapPts: [number, number][] = [];
for (let x = bb.minX + 0.02; x < bb.maxX - 0.02; x += 0.03) {
  for (let y = bb.minY + 0.02; y < bb.maxY - 0.02; y += 0.03) {
    // point-in-copper check via winding on comp contours (even-odd)
    let inside = false;
    for (const contour of best.contours) {
      let wn = false;
      for (let i = 0, j = contour.length - 1; i < contour.length; j = i++) {
        const [xi, yi] = contour[i];
        const [xj, yj] = contour[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) wn = !wn;
      }
      if (wn) inside = !inside;
    }
    if (!inside) continue;
    samples += 1;
    let bestD = Infinity;
    for (const chain of chains) {
      const pts = chain.points;
      for (let i = 0; i + 1 < pts.length; i += 1) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[i + 1];
        const dx = bx - ax;
        const dy = by - ay;
        const len2 = dx * dx + dy * dy;
        const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
        const dd = Math.hypot(x - (ax + dx * t), y - (ay + dy * t));
        if (dd < bestD) bestD = dd;
      }
    }
    if (bestD > params.spotRadius * 1.15) {
      gaps += 1;
      gapPts.push([x, y]);
    }
  }
}
console.log(`coverage gaps: ${gaps}/${samples}`);

// SVG dump
// Zoom around the first gap point
const [gzx, gzy] = gapPts[0] ?? [(bb.minX + bb.maxX) / 2, (bb.minY + bb.maxY) / 2];
const zw = 0.08;
const ox = gzx - zw / 2;
const oy = gzy - zw / 2;
const sc = 1600 / zw;
const s2 = (v: number, o: number) => ((v - o) * sc).toFixed(2);
const polys = best.contours
  .map((c) => `<polygon points="${c.map(([x, y]) => `${s2(x, ox)},${s2(y, oy)}`).join(" ")}" fill="none" stroke="#0a0" stroke-width="0.8"/>`)
  .join("\n");
const colors = ["#c8a000", "#0055ff", "#00aa88", "#cc00cc", "#ff6600", "#666666"];
const lines = ringGroups
  .map((grp, gi) =>
    grp
      .map(
        (ch) =>
          `<polyline points="${ch.points.map(([x, y]) => `${s2(x, ox)},${s2(y, oy)}`).join(" ")}" fill="none" stroke="${colors[gi % colors.length]}" stroke-width="0.8"/>`,
      )
      .join("\n"),
  )
  .join("\n");
const res = residual
  .map((c) => `<polygon points="${c.map(([x, y]) => `${s2(x, ox)},${s2(y, oy)}`).join(" ")}" fill="rgba(255,0,0,0.3)"/>`)
  .join("\n");
const dots = gapPts
  .map(([x, y]) => `<circle cx="${s2(x, ox)}" cy="${s2(y, oy)}" r="2" fill="red"/>`)
  .join("\n");
const surv = step2
  .map((c) => `<polygon points="${c.map(([x, y]) => `${s2(x, ox)},${s2(y, oy)}`).join(" ")}" fill="rgba(0,0,255,0.35)" stroke="#00f" stroke-width="0.5"/>`)
  .join("\n");
fs.writeFileSync(
  path.join(__dirname, "component-at.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" width="${zw * sc}" height="${zw * sc}"><rect width="100%" height="100%" fill="white"/>\n${polys}\n${surv}\n${res}\n${lines}\n${dots}\n</svg>`,
);
console.log("zoomed at gap:", gzx.toFixed(3), gzy.toFixed(3));
// Classify the gap point against the compound (winding) and edge depth
{
  const pt: Point = [gzx, gzy];
  let winding = 0;
  best.contours.forEach((c, i) => {
    let inside = false;
    for (let k = 0, j = c.length - 1; k < c.length; j = k++) {
      const [xi, yi] = c[k];
      const [xj, yj] = c[j];
      if (yi > gzy !== yj > gzy && gzx < ((xj - xi) * (gzy - yi)) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) {
      console.log(`  gap pt inside c[${i}] (signed=${trueSigned(c).toFixed(4)})`);
      winding += trueSigned(c) > 0 ? 1 : -1;
    }
  });
  console.log(`  gap pt winding=${winding} (0 = NOT copper)`);
  // depth: distance to nearest contour edge
  let depth = Infinity;
  for (const c of best.contours) {
    for (let k = 0; k < c.length; k += 1) {
      const [ax, ay] = c[k];
      const [bx, by] = c[(k + 1) % c.length];
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((gzx - ax) * dx + (gzy - ay) * dy) / len2)) : 0;
      const d = Math.hypot(gzx - (ax + dx * t), gzy - (ay + dy * t));
      if (d < depth) depth = d;
    }
  }
  console.log(`  gap pt depth from copper edge=${depth.toFixed(4)} (spotRadius=${params.spotRadius.toFixed(4)})`);
}
console.log("wrote scripts/component-at.svg");

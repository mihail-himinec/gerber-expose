/**
 * Synthetic ring-stroke test ('O' letter): the stroke band must be fully
 * covered and the counter must stay empty.
 * Usage: npx tsx scripts/debug-ring-test.ts
 */
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

import { generateIslandConcentric } from "../src/lib/cam/islandConcentric.ts";
import { buildTraceCorridorContours } from "../src/lib/cam/traceFill.ts";
import type { Point } from "../src/lib/cam/extractGeometry.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const pitch = 0.077;
const spotRadius = 0.05;

function circle(radius: number, n = 128): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2;
    pts.push([Math.cos(a) * radius, Math.sin(a) * radius]);
  }
  return pts;
}

function distToChains(chains: { points: [number, number][] }[], x: number, y: number): number {
  let best = Infinity;
  for (const chain of chains) {
    const pts = chain.points;
    for (let i = 0; i + 1 < pts.length; i += 1) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
      const d = Math.hypot(x - (ax + dx * t), y - (ay + dy * t));
      if (d < best) best = d;
    }
  }
  return best;
}

function checkCase(name: string, bandOuterR: number, bandWidth: number): boolean {
  // Ring stroke as a closed trace corridor — exactly what the pipeline builds.
  const centerline = circle(bandOuterR - bandWidth / 2);
  const contours = buildTraceCorridorContours(centerline, bandWidth, true);
  console.log(`${name}: corridor contours=${contours.length}`);

  const { ringGroups, residual } = generateIslandConcentric(contours, {
    pitch,
    margin: 0,
    spotRadius,
  });
  const chains = ringGroups.flat();
  const holeR = bandOuterR - bandWidth;
  let minCounterDist = Infinity;
  let bandGaps = 0;
  let bandSamples = 0;

  for (let i = 0; i < 720; i += 1) {
    const a = (i / 720) * Math.PI * 2;
    for (let r = holeR + 0.02; r < bandOuterR - 0.02; r += 0.02) {
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      bandSamples += 1;
      if (distToChains(chains, x, y) > spotRadius * 1.15) bandGaps += 1;
    }
  }
  for (const chain of chains) {
    for (const [x, y] of chain.points) {
      const r = Math.hypot(x, y);
      if (r < holeR - 0.005) {
        minCounterDist = Math.min(minCounterDist, holeR - r);
      }
    }
  }

  const ok = bandGaps === 0 && minCounterDist === Infinity;
  console.log(
    `${name}: chains=${chains.length} residual=${residual.length} bandGaps=${bandGaps}/${bandSamples} counterViolations=${minCounterDist === Infinity ? 0 : "YES"} → ${ok ? "OK" : "FAIL"}`,
  );
  return ok;
}

let allOk = true;
allOk = checkCase("narrow O (band 0.15mm)", 0.8, 0.15) && allOk;
allOk = checkCase("medium O (band 0.30mm)", 1.0, 0.3) && allOk;
allOk = checkCase("wide O (band 0.60mm)", 1.5, 0.6) && allOk;

// Pad + trace merged into one component — the user's failing case.
import { connectedFootprintComponents } from "../src/lib/cam/copperComponents.ts";
function checkPadTrace(
  name: string,
  padR: number,
  traceW: number,
  through = false,
  padHole = 0,
): boolean {
  const pad = circle(padR);
  const padContours = padHole > 0 ? [pad, [...circle(padHole)].reverse() as Point[]] : [pad];
  const xs = through ? [[-padR * 3, 0] as Point, [padR * 3, 0] as Point] : [[-padR * 3, 0] as Point, [0, 0] as Point];
  const traceContours = buildTraceCorridorContours(xs, traceW, false);
  const components = connectedFootprintComponents(
    [
      { data: "pad", contours: padContours },
      { data: "trace", contours: traceContours },
    ],
    { touchMargin: spotRadius * 0.5, heal: spotRadius },
  );
  console.log(`${name}: components=${components.length}`);
  let chains: { points: [number, number][] }[] = [];
  for (const comp of components) {
    const { ringGroups, residual } = generateIslandConcentric(comp.contours, {
      pitch,
      margin: 0,
      spotRadius,
    });
    chains = ringGroups.flat();
    console.log(`${name}: chains=${chains.length} residual=${residual.length}`);
  }
  // Sample the pad band (or full disc when no hole)
  let gaps = 0;
  let samples = 0;
  for (let x = -padR + 0.02; x < padR - 0.02; x += 0.04) {
    for (let y = -padR + 0.02; y < padR - 0.02; y += 0.04) {
      const rr = Math.hypot(x, y);
      if (rr > padR - 0.02 || rr < padHole + 0.02) continue;
      samples += 1;
      if (distToChains(chains, x, y) > spotRadius * 1.15) gaps += 1;
    }
  }
  const ok = gaps === 0;
  console.log(`${name}: padGaps=${gaps}/${samples} → ${ok ? "OK" : "FAIL"}`);
  return ok;
}
allOk = checkPadTrace("pad R=0.75 + trace 0.3", 0.75, 0.3) && allOk;
allOk = checkPadTrace("pad R=1.5 + trace 0.5", 1.5, 0.5) && allOk;
allOk = checkPadTrace("pad R=2.5 + trace 0.5", 2.5, 0.5) && allOk;
allOk = checkPadTrace("through pad R=0.75 trace 0.3", 0.75, 0.3, true) && allOk;
allOk = checkPadTrace("through pad R=1.5 trace 0.5", 1.5, 0.5, true) && allOk;
allOk = checkPadTrace("through pad R=2.5 trace 0.5", 2.5, 0.5, true) && allOk;
allOk = checkPadTrace("donut pad R=1.5 hole=0.5 trace 0.5", 1.5, 0.5, true, 0.5) && allOk;
allOk = checkPadTrace("donut pad R=2.0 hole=0.8 trace 0.4", 2.0, 0.4, true, 0.8) && allOk;

// Three donut pads on a bus — the actual screenshot layout
function checkPadRow(name: string, padR: number, hole: number, busW: number, spacing: number): boolean {
  const bus = buildTraceCorridorContours(
    [[-spacing, 0], [spacing * 2, 0]],
    busW,
    false,
  );
  const pads = [0, 1, 2].map((i) => ({
    data: "pad",
    contours: [
      circle(padR).map(([x, y]) => [x + i * spacing, y] as Point),
      ([...circle(hole)].reverse() as Point[]).map(([x, y]) => [x + i * spacing, y] as Point),
    ],
  }));
  const components = connectedFootprintComponents(
    [{ data: "bus", contours: bus }, ...pads],
    { touchMargin: spotRadius * 0.5, heal: spotRadius },
  );
  let chains: { points: [number, number][] }[] = [];
  for (const comp of components) {
    const { ringGroups, residual } = generateIslandConcentric(comp.contours, {
      pitch,
      margin: 0,
      spotRadius,
    });
    chains = ringGroups.flat();
  }
  let gaps = 0;
  let samples = 0;
  for (let i = 0; i < 3; i += 1) {
    const cx = i * spacing;
    for (let x = cx - padR + 0.02; x < cx + padR - 0.02; x += 0.04) {
      for (let y = -padR + 0.02; y < padR - 0.02; y += 0.04) {
        const rr = Math.hypot(x - cx, y);
        if (rr > padR - 0.02 || rr < hole + 0.02) continue;
        samples += 1;
        if (distToChains(chains, x, y) > spotRadius * 1.15) gaps += 1;
      }
    }
  }
  const ok = gaps === 0;
  console.log(`${name}: components=${components.length} padGaps=${gaps}/${samples} → ${ok ? "OK" : "FAIL"}`);
  return ok;
}
allOk = checkPadRow("3 donut pads R=1.5 hole=0.8 bus=0.6", 1.5, 0.8, 0.6, 3.5) && allOk;
allOk = checkPadRow("3 donut pads R=2.0 hole=1.0 bus=1.0", 2.0, 1.0, 1.0, 4.5) && allOk;

// Dump the R=2.5 case with gap samples
{
  const padR = 2.5;
  const pad = circle(padR);
  const traceContours = buildTraceCorridorContours([[-padR * 3, 0], [0, 0]], 0.5, false);
  const components = connectedFootprintComponents(
    [
      { data: "pad", contours: [pad] },
      { data: "trace", contours: traceContours },
    ],
    { touchMargin: spotRadius * 0.5, heal: spotRadius },
  );
  const comp = components[0];
  const { ringGroups, residual } = generateIslandConcentric(comp.contours, {
    pitch,
    margin: 0,
    spotRadius,
    debug: (line) => console.log("  ", line),
  });
  const chains = ringGroups.flat();
  const gapPts: [number, number][] = [];
  for (let x = -padR + 0.02; x < padR - 0.02; x += 0.04) {
    for (let y = -padR + 0.02; y < padR - 0.02; y += 0.04) {
      if (Math.hypot(x, y) > padR - 0.02) continue;
      if (distToChains(chains, x, y) > spotRadius * 1.15) gapPts.push([x, y]);
    }
  }
  const off = padR * 3 + 1;
  const sc = 450 / (padR * 3.2);
  const s2 = (v: number) => ((v + off) * sc).toFixed(2);
  const polys = comp.contours
    .map((c) => `<polygon points="${c.map(([x, y]) => `${s2(x)},${s2(y)}`).join(" ")}" fill="none" stroke="#0a0" stroke-width="1"/>`)
    .join("\n");
  const lines = chains
    .map((ch) => `<polyline points="${ch.points.map(([x, y]) => `${s2(x)},${s2(y)}`).join(" ")}" fill="none" stroke="#c8a000" stroke-width="1"/>`)
    .join("\n");
  const res = residual
    .map((c) => `<polygon points="${c.map(([x, y]) => `${s2(x)},${s2(y)}`).join(" ")}" fill="rgba(0,0,255,0.25)"/>`)
    .join("\n");
  const dots = gapPts
    .map(([x, y]) => `<circle cx="${s2(x)}" cy="${s2(y)}" r="2.5" fill="red"/>`)
    .join("\n");
  fs.writeFileSync(
    path.join(__dirname, "padtrace-test.svg"),
    `<svg xmlns="http://www.w3.org/2000/svg" width="${off * 2 * sc}" height="${off * 2 * sc}"><rect width="100%" height="100%" fill="white"/>\n${polys}\n${res}\n${lines}\n${dots}\n</svg>`,
  );
  console.log("wrote scripts/padtrace-test.svg, residual paths:", residual.length);

  // Radial histogram of chain points inside the pad (right of neck)
  const buckets = new Array(Math.ceil(padR / 0.04)).fill(0);
  for (const chain of chains) {
    for (const [x, y] of chain.points) {
      const r = Math.hypot(x, y);
      if (r < padR && Math.abs(y) < padR) {
        buckets[Math.floor(r / 0.04)] += 1;
      }
    }
  }
  const empty: string[] = [];
  buckets.forEach((n, i) => {
    if (n === 0) empty.push(`${(i * 0.04).toFixed(2)}-${((i + 1) * 0.04).toFixed(2)}`);
  });
  console.log("empty radial buckets:", empty.join(", ") || "none");
}

// Wide annulus SVG for eyeballing
const centerline = circle(1.2);
const contours = buildTraceCorridorContours(centerline, 0.6, true);
const { ringGroups, residual } = generateIslandConcentric(contours, {
  pitch,
  margin: 0,
  spotRadius,
});
const s = (v: number) => ((v + 1.8) * 250).toFixed(2);
const polys = contours
  .map((c) => `<polygon points="${c.map(([x, y]) => `${s(x)},${s(y)}`).join(" ")}" fill="none" stroke="#0a0" stroke-width="1"/>`)
  .join("\n");
const lines = ringGroups.flat()
  .map((ch) => `<polyline points="${ch.points.map(([x, y]) => `${s(x)},${s(y)}`).join(" ")}" fill="none" stroke="#c8a000" stroke-width="1.2"/>`)
  .join("\n");
const res = residual
  .map((c) => `<polygon points="${c.map(([x, y]) => `${s(x)},${s(y)}`).join(" ")}" fill="rgba(255,0,0,0.25)"/>`)
  .join("\n");
fs.writeFileSync(
  path.join(__dirname, "ring-test.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><rect width="900" height="900" fill="white"/>\n${polys}\n${res}\n${lines}\n</svg>`,
);
console.log("wrote scripts/ring-test.svg");
process.exit(allOk ? 0 : 1);

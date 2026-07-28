/**
 * Grid-sample coverage check: % of copper area within spotRadius of a toolpath.
 * Usage: npx tsx scripts/debug-coverage.ts [sampleDir]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { buildCamPlan } from "../src/lib/cam/camPlan.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { buildLayerModel, flattenLayerModel } from "../src/lib/layer/index.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";
import { unionPolygons } from "../src/lib/cam/clipperGeom.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sampleName = process.argv[2] ?? "Altitude-Pressure-Sensor-Breakout";
const samplePath = path.join(__dirname, "../samples", sampleName);

const files = fs
  .readdirSync(samplePath)
  .filter((name) => {
    if (name.startsWith(".")) return false;
    const lower = name.toLowerCase();
    if (lower.startsWith("how-to") || lower.startsWith("readme")) return false;
    return /\.(g[a-z0-9]+|drl|xln|txt)$/i.test(name);
  })
  .map((name) => path.join(samplePath, name));

const readResult = await read(files);
const plotResult = plot(readResult);
const copper = readResult.layers.find((l) => l.type === "copper" && l.side === "top")!;
const parseTree = readResult.parseTreesById[copper.id];
const plotTree = plotResult.plotTreesById[copper.id];

const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.3), "mm");
const params = buildExposureCamParams(pitch, mmToSourceUnits(0.1, "mm"));
const model = buildLayerModel(copper.id, parseTree, plotTree, pitch);
const flattened = flattenLayerModel(model, pitch);

// Copper area as union of all island outers (approx: ignore holes for sampling mask).
const allContours = flattened.islands.flatMap((i) => i.contours);
const copperPolys = unionPolygons(allContours);

function pointInPoly(px: number, py: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > py !== yj > py) {
      const xc = xi + ((py - yi) / (yj - yi)) * (xj - xi);
      if (xc > px) inside = !inside;
    }
  }
  return inside;
}

const b = flattened.bounds;
const step = pitch * 0.8;
const spotR = params.spotRadius;

function coverage(chains: { points: [number, number][] }[]): { covered: number; total: number; gaps: [number, number][] } {
  // Densified chain points per grid cell; exact distance decides coverage.
  const cell = spotR * 0.5;
  const grid = new Map<string, [number, number][]>();
  const key = (x: number, y: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
  for (const chain of chains) {
    for (let i = 1; i < chain.points.length; i += 1) {
      const [x1, y1] = chain.points[i - 1];
      const [x2, y2] = chain.points[i];
      const len = Math.hypot(x2 - x1, y2 - y1);
      const n = Math.max(1, Math.ceil(len / (spotR * 0.25)));
      for (let s = 0; s <= n; s += 1) {
        const t = s / n;
        const px = x1 + (x2 - x1) * t;
        const py = y1 + (y2 - y1) * t;
        const k = key(px, py);
        const arr = grid.get(k);
        if (arr) arr.push([px, py]);
        else grid.set(k, [[px, py]]);
      }
    }
  }

  // Densified at spotR/4 along segments → point-to-segment error ≤ spotR/8.
  const coverDist = spotR * 1.15;
  const reach = Math.ceil(coverDist / cell) + 1;
  let total = 0;
  let covered = 0;
  const gaps: [number, number][] = [];
  for (let x = b.minX; x <= b.maxX; x += step) {
    for (let y = b.minY; y <= b.maxY; y += step) {
      const inCopper = copperPolys.some((poly) => pointInPoly(x, y, poly));
      if (!inCopper) continue;
      total += 1;
      const cx = Math.floor(x / cell);
      const cy = Math.floor(y / cell);
      let best = Infinity;
      for (let dx = -reach; dx <= reach; dx += 1) {
        for (let dy = -reach; dy <= reach; dy += 1) {
          const arr = grid.get(`${cx + dx},${cy + dy}`);
          if (!arr) continue;
          for (const [px, py] of arr) {
            const d = Math.hypot(px - x, py - y);
            if (d < best) best = d;
          }
        }
      }
      if (best <= coverDist) covered += 1;
      else gaps.push([x, y]);
    }
  }
  return { covered, total, gaps };
}

function dumpGaps(engine: string, gaps: [number, number][], chains: { points: [number, number][] }[]): void {
  if (gaps.length === 0) return;
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  const sx = (x: number) => (((x - b.minX) / w) * 800).toFixed(2);
  const sy = (y: number) => ((1 - (y - b.minY) / h) * 800).toFixed(2);
  const copper = copperPolys
    .map(
      (poly) =>
        `<polygon points="${poly.map(([x, y]) => `${sx(x)},${sy(y)}`).join(" ")}" fill="none" stroke="#0a0" stroke-width="0.6"/>`,
    )
    .join("\n");
  const paths = chains
    .map(
      (chain) =>
        `<polyline points="${chain.points.map(([x, y]) => `${sx(x)},${sy(y)}`).join(" ")}" fill="none" stroke="#bbb" stroke-width="0.5"/>`,
    )
    .join("\n");
  const r = (step / Math.max(w, h)) * 800;
  const dots = gaps
    .map(([x, y]) => `<circle cx="${sx(x)}" cy="${sy(y)}" r="${r.toFixed(2)}" fill="red"/>`)
    .join("\n");
  const out = path.join(__dirname, `gaps-${sampleName}-${engine}.svg`);
  fs.writeFileSync(
    out,
    `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"><rect width="800" height="800" fill="white"/>\n${copper}\n${paths}\n${dots}\n</svg>`,
  );
  console.log(`wrote ${out}`);
}

const dump = process.argv.includes("--dump-gaps");

for (const engine of ["legacy", "v2"] as const) {
  const plan = buildCamPlan(model, params, { algorithm: "offset", fillEngine: engine });
  const c = coverage(plan.fill.chains);
  console.log(engine, {
    coveragePct: ((c.covered / Math.max(c.total, 1)) * 100).toFixed(1),
    samples: c.total,
  });
  if (dump && engine === "v2") dumpGaps(engine, c.gaps, plan.fill.chains);
}

const hatchPlan = buildCamPlan(model, params, { algorithm: "hatch" });
const hc = coverage(hatchPlan.fill.chains);
console.log("hatch", {
  coveragePct: ((hc.covered / Math.max(hc.total, 1)) * 100).toFixed(1),
  samples: hc.total,
});

import { drillFile, GerberWriter, type Point } from "./gerberWriter";

const BOARD_W = 60;
const BOARD_H = 80;
const MARGIN = 3;

function boardOutline(): string {
  const g = new GerberWriter();
  const w = 0.1;
  const d = g.circle(w);
  g.select(d);
  g.rectOutline(MARGIN, MARGIN, BOARD_W - MARGIN * 2, BOARD_H - MARGIN * 2);
  return g.toString("Board outline — PCB test pattern");
}

function topCopper(): string {
  const g = new GerberWriter();
  const ox = MARGIN + 2;
  const oy = MARGIN + 2;

  // --- Trace width ladder (horizontal) ---
  const widths = [0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.75, 1.0, 1.5, 2.0];
  let y = oy + 2;
  for (const w of widths) {
    const d = g.circle(w);
    g.select(d);
    g.line(ox, y, ox + 24, y);
    y += Math.max(w * 2.5, 0.35);
  }

  // --- Spacing pairs (vertical traces) ---
  const spacings = [0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5];
  const traceW = 0.2;
  const dTrace = g.circle(traceW);
  let sx = ox + 28;
  let sy = oy + 2;
  for (const gap of spacings) {
    g.select(dTrace);
    g.line(sx, sy, sx, sy + 8);
    g.line(sx + traceW + gap, sy, sx + traceW + gap, sy + 8);
    sy += 9;
  }

  // --- Pads: round flashes ---
  const padSizes = [0.3, 0.5, 0.8, 1.0, 1.5, 2.0];
  let px = ox;
  let py = oy + 38;
  for (const size of padSizes) {
    const d = g.circle(size);
    g.select(d);
    g.flash(px, py);
    px += size + 1.2;
    if (px > ox + 24) {
      px = ox;
      py += 3;
    }
  }

  // --- Rectangular pads ---
  const rects: Array<[number, number]> = [
    [0.6, 0.6],
    [1.0, 1.0],
    [1.5, 0.8],
    [2.0, 2.0],
  ];
  px = ox + 28;
  py = oy + 38;
  for (const [rw, rh] of rects) {
    const d = g.rect(rw, rh);
    g.select(d);
    g.flash(px, py);
    py += rh + 1.2;
  }

  // --- Polygon pours ---
  // Solid triangle
  g.region([
    [ox, oy + 58],
    [ox + 8, oy + 58],
    [ox + 4, oy + 52],
  ]);

  // Ring (annulus) — even-odd outer + inner
  const ringCx = ox + 14;
  const ringCy = oy + 55;
  g.regionEvenOdd([
    circlePoly(ringCx, ringCy, 4, 48),
    circlePoly(ringCx, ringCy, 2.5, 48),
  ]);

  // Letter "o" bowl — outer + inner loop
  g.regionEvenOdd([
    circlePoly(ox + 24, oy + 55, 2.2, 40),
    circlePoly(ox + 24, oy + 55, 1.0, 40),
  ]);

  // Letter "e" — open stroke buffered as ring (outer arc + inner)
  const eCx = ox + 32;
  const eCy = oy + 55;
  g.regionEvenOdd([
    circlePoly(eCx, eCy, 2.5, 48),
    circlePoly(eCx + 0.3, eCy, 1.3, 48),
  ]);

  // Large pour with rectangular hole
  g.regionEvenOdd([
    rectPoly(ox + 38, oy + 50, 14, 10),
    rectPoly(ox + 41, oy + 53, 8, 4),
  ]);

  // --- 45° traces ---
  const d45 = g.circle(0.25);
  g.select(d45);
  g.line(ox + 38, oy + 66, ox + 48, oy + 56);
  g.line(ox + 38, oy + 68, ox + 50, oy + 56);

  // --- Curved trace (approximated circle segment) ---
  const arc = circlePoly(ox + 52, oy + 66, 4, 24).slice(0, 14);
  g.select(d45);
  g.move(arc[0][0], arc[0][1]);
  for (let i = 1; i < arc.length; i += 1) {
    g.draw(arc[i][0], arc[i][1]);
  }

  // --- Fine parallel hatch test zone (0.2 mm pitch lines) ---
  const hatchD = g.circle(0.15);
  g.select(hatchD);
  for (let i = 0; i < 8; i += 1) {
    const hy = oy + 66 + i * 0.25;
    g.line(ox, hy, ox + 10, hy);
  }

  return g.toString("Top copper — PCB test pattern");
}

function circlePoly(cx: number, cy: number, r: number, segments: number): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i < segments; i += 1) {
    const a = (i / segments) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

function rectPoly(x: number, y: number, w: number, h: number): Point[] {
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
}

function drillLayer(): string {
  const hits: Array<{ x: number; y: number; diameter: number }> = [];
  const ox = MARGIN + 2;
  const oy = MARGIN + 2;
  const sizes = [0.3, 0.5, 0.8, 1.0, 1.5, 2.0, 2.5, 3.0];
  let x = ox + 40;
  let y = oy + 2;
  for (const d of sizes) {
    hits.push({ x, y, diameter: d });
    y += 4;
  }
  // Mounting holes in corners (inside outline)
  const inset = MARGIN + 4;
  hits.push({ x: inset, y: inset, diameter: 3.2 });
  hits.push({ x: BOARD_W - inset, y: inset, diameter: 3.2 });
  hits.push({ x: inset, y: BOARD_H - inset, diameter: 3.2 });
  hits.push({ x: BOARD_W - inset, y: BOARD_H - inset, diameter: 3.2 });
  return drillFile(hits, "Drill — PCB test pattern");
}

export function generatePcbTestPatternFiles(): File[] {
  return [
    new File([topCopper()], "Gerber_TopLayer.GTL", { type: "text/plain" }),
    new File([boardOutline()], "Gerber_BoardOutlineLayer.GKO", { type: "text/plain" }),
    new File([drillLayer()], "Drill_Through.DRL", { type: "text/plain" }),
  ];
}

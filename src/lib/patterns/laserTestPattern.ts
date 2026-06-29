import { GerberWriter, type Point } from "./gerberWriter";

const SIZE = 100;
const MARGIN = 2;

function boardOutline(): string {
  const g = new GerberWriter();
  const d = g.circle(0.1);
  g.select(d);
  g.rectOutline(MARGIN, MARGIN, SIZE - MARGIN * 2, SIZE - MARGIN * 2);
  return g.toString("Board outline — laser calibration");
}

function topCopper(): string {
  const g = new GerberWriter();
  const inner = MARGIN + 4;
  const innerSize = SIZE - (MARGIN + 4) * 2;

  // --- 10 mm grid with 1 mm subdivisions ---
  const gridFine = g.circle(0.08);
  g.select(gridFine);
  for (let x = inner; x <= inner + innerSize + 1e-6; x += 1) {
    const major = Math.abs(x - inner) % 10 < 1e-6 || Math.abs(x - inner - innerSize) < 1e-6;
    if (!major && Math.abs(x - inner) % 10 > 1e-6) {
      g.line(x, inner, x, inner + innerSize);
    }
  }
  for (let y = inner; y <= inner + innerSize + 1e-6; y += 1) {
    const major = Math.abs(y - inner) % 10 < 1e-6 || Math.abs(y - inner - innerSize) < 1e-6;
    if (!major && Math.abs(y - inner) % 10 > 1e-6) {
      g.line(inner, y, inner + innerSize, y);
    }
  }
  const gridMajor = g.circle(0.15);
  g.select(gridMajor);
  for (let x = inner; x <= inner + innerSize + 1e-6; x += 10) {
    g.line(x, inner, x, inner + innerSize);
  }
  for (let y = inner; y <= inner + innerSize + 1e-6; y += 10) {
    g.line(inner, y, inner + innerSize, y);
  }

  // --- Center crosshair (5 mm arms) ---
  const cx = SIZE / 2;
  const cy = SIZE / 2;
  const crossD = g.circle(0.12);
  g.select(crossD);
  g.line(cx - 5, cy, cx + 5, cy);
  g.line(cx, cy - 5, cx, cy + 5);
  const centerFlash = g.circle(0.4);
  g.select(centerFlash);
  g.flash(cx, cy);

  // --- Focus rings (concentric circles) ---
  const ringD = g.circle(0.12);
  g.select(ringD);
  for (const r of [2, 4, 6, 8, 10, 15, 20, 25, 30, 35, 40]) {
    g.circleOutline(cx, cy, r, 72);
  }

  // --- Resolution: parallel line pairs (decreasing gap) ---
  const resX = inner + 2;
  let resY = inner + 2;
  const lineW = 0.15;
  const resD = g.circle(lineW);
  const gaps = [0.05, 0.08, 0.1, 0.12, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5];
  for (const gap of gaps) {
    g.select(resD);
    g.line(resX, resY, resX + 12, resY);
    g.line(resX, resY + lineW + gap, resX + 12, resY + lineW + gap);
    resY += lineW + gap + 0.6;
  }

  // --- Line width ladder ---
  const lwX = inner + 16;
  let lwY = inner + 2;
  for (const w of [0.05, 0.08, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.75, 1.0]) {
    const d = g.circle(w);
    g.select(d);
    g.line(lwX, lwY, lwX + 14, lwY);
    lwY += Math.max(w * 2.2, 0.35);
  }

  // --- Corner / squareness test (nested squares, 0.2 mm offset) ---
  const sqX = inner + innerSize - 22;
  const sqY = inner + 2;
  const sqD = g.circle(0.1);
  g.select(sqD);
  for (let i = 0; i < 8; i += 1) {
    const off = i * 0.2;
    g.rectOutline(sqX + off, sqY + off, 18 - off * 2, 18 - off * 2);
  }

  // --- Power test bars (same width, increasing length) ---
  const barX = inner + 2;
  const barY = inner + innerSize - 14;
  const barW = 0.8;
  const barD = g.circle(barW);
  g.select(barD);
  for (let i = 0; i < 10; i += 1) {
    const len = 2 + i * 1.5;
    g.line(barX, barY + i * 1.2, barX + len, barY + i * 1.2);
  }

  // --- Diagonal skew test (X) ---
  const diagD = g.circle(0.12);
  g.select(diagD);
  const d0 = inner + innerSize - 20;
  const d1 = inner + innerSize - 4;
  g.line(d0, d0, d1, d1);
  g.line(d1, d0, d0, d1);

  // --- Hatch density zones (different pitches) ---
  const pitches = [0.1, 0.15, 0.2, 0.3, 0.5];
  let hx = inner + 34;
  const hy = inner + innerSize - 16;
  for (const pitch of pitches) {
    const hd = g.circle(Math.min(pitch * 0.85, 0.12));
    g.select(hd);
    for (let row = 0; row < 12; row += 1) {
      const y = hy + row * pitch;
      g.line(hx, y, hx + 8, y);
    }
    hx += 10;
  }

  // --- Isolation channel reference (concentric offset rings around a pad) ---
  const isoCx = inner + innerSize - 8;
  const isoCy = inner + innerSize - 8;
  const padD = g.circle(2.0);
  g.select(padD);
  g.flash(isoCx, isoCy);
  const isoLine = g.circle(0.12);
  g.select(isoLine);
  for (const r of [1.2, 1.4, 1.6, 1.8, 2.0, 2.2]) {
    g.circleOutline(isoCx, isoCy, r, 48);
  }

  return g.toString("Top copper — laser calibration");
}

export function generateLaserTestPatternFiles(): File[] {
  return [
    new File([topCopper()], "Gerber_TopLayer.GTL", { type: "text/plain" }),
    new File([boardOutline()], "Gerber_BoardOutlineLayer.GKO", { type: "text/plain" }),
  ];
}

import { GerberWriter } from "./gerberWriter";
import { strokeText } from "./strokeText";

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
  const labelD = g.circle(0.09);
  const textH = 1.35;

  // --- Compact 40×40 mm grid + focus rings (not full-field) ---
  const gridSize = 40;
  const gridX = inner + (innerSize - gridSize) / 2;
  const gridY = inner + 26;
  const gcx = gridX + gridSize / 2;
  const gcy = gridY + gridSize / 2;

  const gridFine = g.circle(0.08);
  g.select(gridFine);
  for (let x = gridX; x <= gridX + gridSize + 1e-6; x += 5) {
    const major = Math.abs(x - gridX) % 10 < 1e-6 || Math.abs(x - gridX - gridSize) < 1e-6;
    if (!major) {
      g.line(x, gridY, x, gridY + gridSize);
    }
  }
  for (let y = gridY; y <= gridY + gridSize + 1e-6; y += 5) {
    const major = Math.abs(y - gridY) % 10 < 1e-6 || Math.abs(y - gridY - gridSize) < 1e-6;
    if (!major) {
      g.line(gridX, y, gridX + gridSize, y);
    }
  }
  const gridMajor = g.circle(0.15);
  g.select(gridMajor);
  for (let x = gridX; x <= gridX + gridSize + 1e-6; x += 10) {
    g.line(x, gridY, x, gridY + gridSize);
  }
  for (let y = gridY; y <= gridY + gridSize + 1e-6; y += 10) {
    g.line(gridX, y, gridX + gridSize, y);
  }

  g.select(labelD);
  for (let i = 0; i <= 4; i += 1) {
    const x = gridX + i * 10;
    const y = gridY + i * 10;
    strokeText(g, String(i * 10), x, gridY - 2.3, textH, { align: "center" });
    if (i > 0) {
      strokeText(g, String(i * 10), gridX - 0.4, y - textH / 2, textH, { align: "right" });
    }
  }

  // Crosshair + focus rings inside the grid only (max R15).
  const crossD = g.circle(0.12);
  g.select(crossD);
  g.line(gcx - 5, gcy, gcx + 5, gcy);
  g.line(gcx, gcy - 5, gcx, gcy + 5);
  const centerFlash = g.circle(0.4);
  g.select(centerFlash);
  g.flash(gcx, gcy);
  g.select(labelD);
  strokeText(g, "5", gcx + 5.4, gcy + 1.1, textH);

  const ringD = g.circle(0.12);
  g.select(ringD);
  for (const r of [2, 4, 6, 8, 10, 12, 15]) {
    g.circleOutline(gcx, gcy, r, 64);
  }
  g.select(labelD);
  for (const r of [10, 15]) {
    strokeText(g, `R${r}`, gcx + r + 0.35, gcy + 0.3, 1.15);
  }

  // --- Resolution: parallel line pairs (decreasing gap) ---
  const resX = inner + 5.5;
  let resY = inner + 2;
  const resLen = 10;
  const lineW = 0.15;
  const resD = g.circle(lineW);
  const gaps = [0.05, 0.08, 0.1, 0.12, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5];
  const pairLabelH = 0.95;
  gaps.forEach((gap, index) => {
    g.select(resD);
    g.line(resX, resY, resX + resLen, resY);
    g.line(resX, resY + lineW + gap, resX + resLen, resY + lineW + gap);
    g.select(labelD);
    const labelX = resX - 0.5 - (index % 2) * 2.8;
    strokeText(
      g,
      formatMm(gap),
      labelX,
      resY + (lineW + gap) / 2 - pairLabelH / 2,
      pairLabelH,
      { align: "right" },
    );
    resY += lineW + gap + 0.6;
  });

  // --- Line width ladder ---
  const lwX = inner + 24;
  let lwY = inner + 2;
  const lwLen = 12;
  const widths = [0.05, 0.08, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.75, 1.0];
  const widthLabelH = 0.95;
  const widthPitch = 1.7;
  widths.forEach((w, index) => {
    const d = g.circle(w);
    g.select(d);
    g.line(lwX, lwY, lwX + lwLen, lwY);
    g.select(labelD);
    const labelX = lwX + lwLen + 0.5 + (index % 2) * 3.6;
    strokeText(g, `W${formatMm(w)}`, labelX, lwY - widthLabelH / 2, widthLabelH);
    lwY += widthPitch;
  });

  // --- Corner / squareness test (nested squares, 0.2 mm offset) ---
  const sqX = inner + innerSize - 22;
  const sqY = inner + 2;
  const sqD = g.circle(0.1);
  g.select(sqD);
  for (let i = 0; i < 8; i += 1) {
    const off = i * 0.2;
    g.rectOutline(sqX + off, sqY + off, 18 - off * 2, 18 - off * 2);
  }
  g.select(labelD);
  strokeText(g, "0.2", sqX + 18.4, sqY + 8, 1.1);

  // --- Power test bars (same width, increasing length) ---
  const barX = inner + 2;
  const barY = inner + innerSize - 14;
  const barW = 0.8;
  const barD = g.circle(barW);
  const barPitch = 1.55;
  const barLabelH = 0.95;
  g.select(barD);
  for (let i = 0; i < 10; i += 1) {
    const len = 2 + i * 1.5;
    const y = barY + i * barPitch;
    g.line(barX, y, barX + len, y);
    g.select(labelD);
    strokeText(g, formatMm(len), barX + len + 0.5, y - barLabelH / 2, barLabelH);
    g.select(barD);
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
    g.select(labelD);
    strokeText(g, `P${formatMm(pitch)}`, hx + 4, hy - 2.2, 1.1, { align: "center" });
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
  g.select(labelD);
  strokeText(g, "0.2", isoCx + 2.6, isoCy - 0.5, 1.1);

  return g.toString("Top copper — laser calibration");
}

function formatMm(value: number): string {
  if (Number.isInteger(value) || Math.abs(value - Math.round(value)) < 1e-9) {
    return String(Math.round(value));
  }
  return String(value);
}

export function generateLaserTestPatternFiles(): File[] {
  return [
    new File([topCopper()], "Gerber_TopLayer.GTL", { type: "text/plain" }),
    new File([boardOutline()], "Gerber_BoardOutlineLayer.GKO", { type: "text/plain" }),
  ];
}

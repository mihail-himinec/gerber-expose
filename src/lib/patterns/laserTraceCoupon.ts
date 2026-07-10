import { GerberWriter } from "./gerberWriter";
import { strokeText } from "./strokeText";

/** Compact photoresist coupon: trace widths + clearances only. */
const BOARD_W = 28;
const BOARD_H = 34;
const MARGIN = 1.2;

function boardOutline(): string {
  const g = new GerberWriter();
  const d = g.circle(0.1);
  g.select(d);
  g.rectOutline(MARGIN, MARGIN, BOARD_W - MARGIN * 2, BOARD_H - MARGIN * 2);
  return g.toString("Board outline — laser trace coupon");
}

function topCopper(): string {
  const g = new GerberWriter();
  const labelD = g.circle(0.08);
  const labelH = 0.9;
  const ox = MARGIN + 1.2;
  const oy = MARGIN + 2.4;

  g.select(labelD);
  strokeText(g, "W", ox + 4, BOARD_H - MARGIN - 2.2, 1.2, { align: "center" });
  strokeText(g, "G", ox + 16, BOARD_H - MARGIN - 2.2, 1.2, { align: "center" });

  // --- Trace width ladder (left) ---
  const widths = [0.05, 0.08, 0.1, 0.12, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.75, 1.0];
  const lwX = ox;
  const lwLen = 8;
  const widthPitch = 2.15;
  let lwY = oy;
  widths.forEach((w, index) => {
    const d = g.circle(w);
    g.select(d);
    g.line(lwX, lwY, lwX + lwLen, lwY);
    g.select(labelD);
    const labelX = lwX + lwLen + 0.45 + (index % 2) * 0.15;
    strokeText(g, formatMm(w), labelX, lwY - labelH / 2, labelH);
    lwY += widthPitch;
  });

  // --- Clearance pairs (right): fixed 0.15 mm traces, varying gap ---
  const gaps = [0.05, 0.08, 0.1, 0.12, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.75, 1.0];
  const gapX = ox + 12.5;
  const gapLen = 8;
  const traceW = 0.15;
  const gapD = g.circle(traceW);
  const gapPitch = 2.15;
  let gapY = oy;
  gaps.forEach((gap, index) => {
    g.select(gapD);
    g.line(gapX, gapY, gapX + gapLen, gapY);
    g.line(gapX, gapY + traceW + gap, gapX + gapLen, gapY + traceW + gap);
    g.select(labelD);
    const labelX = gapX + gapLen + 0.45 + (index % 2) * 0.15;
    strokeText(
      g,
      formatMm(gap),
      labelX,
      gapY + (traceW + gap) / 2 - labelH / 2,
      labelH,
    );
    gapY += gapPitch;
  });

  return g.toString("Top copper — laser trace coupon");
}

function formatMm(value: number): string {
  if (Number.isInteger(value) || Math.abs(value - Math.round(value)) < 1e-9) {
    return String(Math.round(value));
  }
  return String(value);
}

export function generateLaserTraceCouponFiles(): File[] {
  return [
    new File([topCopper()], "Gerber_TopLayer.GTL", { type: "text/plain" }),
    new File([boardOutline()], "Gerber_BoardOutlineLayer.GKO", { type: "text/plain" }),
  ];
}

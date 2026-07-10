import type { GerberWriter } from "./gerberWriter";

/**
 * Minimal stroke glyphs in a 5×7 cell (x: 0–4, y: 0–6).
 * Enough for calibration size labels: digits, decimal point, and a few letters.
 */
type Stroke = Array<[number, number]>;

const GLYPHS: Record<string, Stroke[]> = {
  "0": [
    [
      [1, 0],
      [3, 0],
      [4, 1],
      [4, 5],
      [3, 6],
      [1, 6],
      [0, 5],
      [0, 1],
      [1, 0],
    ],
  ],
  "1": [
    [
      [1, 1],
      [2, 0],
      [2, 6],
    ],
    [
      [1, 6],
      [3, 6],
    ],
  ],
  "2": [
    [
      [0, 1],
      [1, 0],
      [3, 0],
      [4, 1],
      [4, 2],
      [0, 6],
      [4, 6],
    ],
  ],
  "3": [
    [
      [0, 1],
      [1, 0],
      [3, 0],
      [4, 1],
      [4, 2],
      [2, 3],
      [4, 4],
      [4, 5],
      [3, 6],
      [1, 6],
      [0, 5],
    ],
  ],
  "4": [
    [
      [3, 0],
      [0, 4],
      [4, 4],
    ],
    [
      [3, 0],
      [3, 6],
    ],
  ],
  "5": [
    [
      [4, 0],
      [0, 0],
      [0, 3],
      [3, 3],
      [4, 4],
      [4, 5],
      [3, 6],
      [1, 6],
      [0, 5],
    ],
  ],
  "6": [
    [
      [3, 0],
      [1, 0],
      [0, 1],
      [0, 5],
      [1, 6],
      [3, 6],
      [4, 5],
      [4, 4],
      [3, 3],
      [0, 3],
    ],
  ],
  "7": [
    [
      [0, 0],
      [4, 0],
      [1, 6],
    ],
  ],
  "8": [
    [
      [1, 0],
      [3, 0],
      [4, 1],
      [4, 2],
      [3, 3],
      [1, 3],
      [0, 2],
      [0, 1],
      [1, 0],
    ],
    [
      [1, 3],
      [3, 3],
      [4, 4],
      [4, 5],
      [3, 6],
      [1, 6],
      [0, 5],
      [0, 4],
      [1, 3],
    ],
  ],
  "9": [
    [
      [1, 6],
      [3, 6],
      [4, 5],
      [4, 1],
      [3, 0],
      [1, 0],
      [0, 1],
      [0, 2],
      [1, 3],
      [4, 3],
    ],
  ],
  ".": [
    [
      [1.5, 5.5],
      [2.5, 5.5],
      [2.5, 6],
      [1.5, 6],
      [1.5, 5.5],
    ],
  ],
  m: [
    [
      [0, 6],
      [0, 2],
      [1, 1],
      [2, 2],
      [2, 6],
    ],
    [
      [2, 2],
      [3, 1],
      [4, 2],
      [4, 6],
    ],
  ],
  R: [
    [
      [0, 6],
      [0, 0],
      [3, 0],
      [4, 1],
      [4, 2],
      [3, 3],
      [0, 3],
    ],
    [
      [2, 3],
      [4, 6],
    ],
  ],
  W: [
    [
      [0, 0],
      [1, 6],
      [2, 3],
      [3, 6],
      [4, 0],
    ],
  ],
  P: [
    [
      [0, 6],
      [0, 0],
      [3, 0],
      [4, 1],
      [4, 2],
      [3, 3],
      [0, 3],
    ],
  ],
  G: [
    [
      [4, 1],
      [3, 0],
      [1, 0],
      [0, 1],
      [0, 5],
      [1, 6],
      [3, 6],
      [4, 5],
      [4, 3],
      [2, 3],
    ],
  ],
};

const CELL_W = 5;
const CELL_H = 7;

/** Draw stroke text with the currently selected aperture. */
export function strokeText(
  g: GerberWriter,
  text: string,
  x: number,
  y: number,
  heightMm: number,
  options?: { align?: "left" | "center" | "right"; letterSpacing?: number },
): void {
  const align = options?.align ?? "left";
  const letterSpacing = options?.letterSpacing ?? 1.1;
  const scale = heightMm / CELL_H;
  const advance = CELL_W * scale * letterSpacing;
  const width = Math.max(text.length, 1) * advance - CELL_W * scale * (letterSpacing - 1);
  let cursor = x;
  if (align === "center") {
    cursor = x - width / 2;
  } else if (align === "right") {
    cursor = x - width;
  }

  for (const ch of text) {
    const glyph = GLYPHS[ch] ?? GLYPHS[ch.toUpperCase()] ?? GLYPHS[ch.toLowerCase()];
    if (!glyph) {
      cursor += advance * 0.6;
      continue;
    }
    for (const stroke of glyph) {
      if (stroke.length === 0) {
        continue;
      }
      const [x0, y0] = stroke[0];
      g.move(cursor + x0 * scale, y + (CELL_H - y0) * scale);
      for (let i = 1; i < stroke.length; i += 1) {
        const [sx, sy] = stroke[i];
        g.draw(cursor + sx * scale, y + (CELL_H - sy) * scale);
      }
    }
    cursor += advance;
  }
}

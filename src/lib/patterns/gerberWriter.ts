/** Minimal RS-274X Gerber writer (mm, 4 decimal places). */

export type Point = [number, number];

export interface GerberAperture {
  id: number;
  /** Circle diameter in mm. */
  circle?: number;
  /** Rectangle width × height in mm. */
  rect?: [number, number];
  /** Rounded rect width × height, optional corner radius. */
  roundRect?: [number, number, number?];
}

export class GerberWriter {
  private apertures = new Map<number, string>();
  private body: string[] = [];
  private nextApertureId = 10;

  /** Register a circle aperture; returns D-code. */
  circle(diameterMm: number): number {
    const id = this.nextApertureId++;
    this.apertures.set(id, `%ADD${id}C,${diameterMm.toFixed(4)}*%`);
    return id;
  }

  /** Register a rectangle aperture; returns D-code. */
  rect(widthMm: number, heightMm: number): number {
    const id = this.nextApertureId++;
    this.apertures.set(id, `%ADD${id}R,${widthMm.toFixed(4)}X${heightMm.toFixed(4)}*%`);
    return id;
  }

  select(aperture: number): void {
    this.body.push(`G54D${aperture}*`);
  }

  move(x: number, y: number): void {
    this.body.push(`G01${coord(x, y)}D02*`);
  }

  draw(x: number, y: number): void {
    this.body.push(`G01${coord(x, y)}D01*`);
  }

  flash(x: number, y: number): void {
    this.body.push(`G01${coord(x, y)}D03*`);
  }

  /** Filled polygon region (LPD). */
  region(contour: Point[]): void {
    if (contour.length < 3) {
      return;
    }
    this.body.push("G36*");
    this.move(contour[0][0], contour[0][1]);
    for (let i = 1; i < contour.length; i += 1) {
      this.draw(contour[i][0], contour[i][1]);
    }
    this.draw(contour[0][0], contour[0][1]);
    this.body.push("G37*");
  }

  /** Even-odd compound region (outer + holes). */
  regionEvenOdd(contours: Point[][]): void {
    const valid = contours.filter((c) => c.length >= 3);
    if (valid.length === 0) {
      return;
    }
    this.body.push("G36*");
    for (const contour of valid) {
      this.move(contour[0][0], contour[0][1]);
      for (let i = 1; i < contour.length; i += 1) {
        this.draw(contour[i][0], contour[i][1]);
      }
      this.draw(contour[0][0], contour[0][1]);
    }
    this.body.push("G37*");
  }

  line(x1: number, y1: number, x2: number, y2: number): void {
    this.move(x1, y1);
    this.draw(x2, y2);
  }

  rectOutline(x: number, y: number, w: number, h: number): void {
    this.line(x, y, x + w, y);
    this.line(x + w, y, x + w, y + h);
    this.line(x + w, y + h, x, y + h);
    this.line(x, y + h, x, y);
  }

  circleOutline(cx: number, cy: number, radius: number, segments = 64): void {
    if (radius <= 0) {
      return;
    }
    const pts: Point[] = [];
    for (let i = 0; i < segments; i += 1) {
      const a = (i / segments) * Math.PI * 2;
      pts.push([cx + Math.cos(a) * radius, cy + Math.sin(a) * radius]);
    }
    this.move(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i += 1) {
      this.draw(pts[i][0], pts[i][1]);
    }
    this.draw(pts[0][0], pts[0][1]);
  }

  toString(title: string): string {
    const header = [
      `G04 ${title}*`,
      "%FSLAX24Y24*%",
      "%MOMM*%",
      "G90*",
      "G70*",
      "",
      ...this.apertures.values(),
      "",
      "%LPD*%",
    ];
    return [...header, ...this.body, "M02*", ""].join("\n");
  }
}

function coord(x: number, y: number): string {
  const sx = Math.round(x * 10000);
  const sy = Math.round(y * 10000);
  return `X${sx}Y${sy}`;
}

export function drillFile(hits: Array<{ x: number; y: number; diameter: number }>, title: string): string {
  const lines = [
    "M48",
    "METRIC,LZ,000.000",
    `; ${title}`,
    "FMAT,2",
  ];
  const tools = new Map<number, number>();
  let toolNum = 1;
  for (const hit of hits) {
    const d = hit.diameter;
    let t = [...tools.entries()].find(([, dia]) => Math.abs(dia - d) < 1e-6)?.[0];
    if (!t) {
      t = toolNum++;
      tools.set(t, d);
      lines.push(`T${String(t).padStart(2, "0")}C${d.toFixed(3)}`);
    }
  }
  lines.push("%", "G05", "G90");

  let currentTool = 0;
  for (const hit of hits) {
    const t = [...tools.entries()].find(([, dia]) => Math.abs(dia - hit.diameter) < 1e-6)![0];
    if (t !== currentTool) {
      lines.push(`T${String(t).padStart(2, "0")}`);
      currentTool = t;
    }
    const x = hit.x.toFixed(3);
    const y = hit.y.toFixed(3);
    lines.push(`X${x}Y${y}`);
  }
  lines.push("M30");
  return `${lines.join("\n")}\n`;
}
